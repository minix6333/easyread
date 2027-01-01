/* 桌面上的精靈：角色、圍成一圈的泡泡選單、放檔案進來、專注計時。另外一種樣子是選字後的工具列（?bar=1）。
   視窗的事（在哪裡、穿不穿透、跳到哪裡）在 electron/sprite.cjs；這裡只回報「看得到的地方在哪」（hits），滑鼠到了那裡才收得到點擊。
   平常不動：沒有計時器、沒有動畫在跑，只有眨眼。 */
(function (PR) {
  "use strict";
  const $ = (s) => document.querySelector(s), t = PR.t, D = window.foliSprite, esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const call = (a, x) => (D ? D.call(a, x) : Promise.resolve(null)), calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let cfg = {}, token = "";
  const fresh = async () => { const d = await fetch("/api/sprite").then((r) => r.json()).catch(() => null), was = token; token = (d && d.token) || token; return token !== was; };
  const api = async (path, body, raw, again) => { const r = await fetch(path, { method: "POST", headers: { "X-Token": token, "Content-Type": raw || "application/json" }, body: raw ? body : JSON.stringify(body || {}) }), d = await r.json().catch(() => ({})); if (r.status === 403 && !again && (await fresh())) return api(path, body, raw, true); if (!r.ok) throw new Error(d.error || r.status); return d; };  // 後端重開過權杖會換：拿新的再送一次

  /* ========== 選字後的工具列 ========== */
  function barPage() {
    const el = $("#bar"); el.hidden = false; document.body.classList.add("bar"); let text = "", shut = 0;
    const show = (s) => { text = s; const k = PR.spKind(s), set = PR.spTools(k).main.filter((x) => x !== "find").slice(0, 5); el.innerHTML = set.concat("more").map((x, i) => '<button type="button" data-k="' + x + '" style="--i:' + i + '" title="' + esc(x === "more" ? t("更多") : PR.spName(x)) + '">' + PR.spIco(x) + "</button>").join(""); el.classList.remove("in"); void el.offsetWidth; el.classList.add("in"); clearTimeout(shut); shut = setTimeout(() => call("off"), 7000); };
    el.addEventListener("pointerenter", () => clearTimeout(shut)); el.addEventListener("pointerleave", () => { shut = setTimeout(() => call("off"), 2600); });
    el.addEventListener("click", (e) => { const b = e.target.closest("[data-k]"); if (b) call("open", { mode: b.dataset.k === "more" ? "pick" : b.dataset.k, text, how: "selection" }); });
    if (D) D.on((m) => { if (m.k === "bar") show(m.text); }); PR._bar = show;
  }
  if (/[?&]bar=1/.test(location.search)) { barPage(); return; }

  /* ========== 角色 ========== */
  const pet = $("#pet"), host = $("#kelvin"), ring = $("#ring"), tape = $("#tape"); pet.hidden = false;
  const k = PR.Kelvin(host); let S = { open: false, more: false, text: "", how: "none", kind: "none", edge: "", over: false, drag: null, mood: "idle", timer: null, asleep: false }, custom = null;

  /* ---------- 看得到的地方 ---------- */
  function hits() { const r = [], b = host.getBoundingClientRect(), cx = b.left + b.width / 2; r.push({ x: cx, y: b.bottom - b.height * 0.42, r: b.width * 0.4 }, { x: cx - b.width * 0.16, y: b.top + b.height * 0.02, w: b.width * 0.32, h: b.height * 0.36 }); if (S.open) { ring.querySelectorAll("button").forEach((e) => r.push({ x: +e.dataset.x, y: +e.dataset.y, r: 27 })); r.push({ x: 40, y: 70, w: 300, h: 240 }); } call("hits", r); }

  /* ---------- 上面那張標籤 ---------- */
  let tapeT = 0; const say = (s, ms, cls) => { clearTimeout(tapeT); tape.textContent = s || ""; tape.className = (s ? "on " : "") + (cls || ""); if (s && ms) tapeT = setTimeout(() => say(rest()), ms); };
  const rest = () => { if (!S.open) return ""; const s = S.text.replace(/\s+/g, " "); return s ? (S.how === "clipboard" ? t("剪貼簿：") : "") + (s.length > 30 ? s.slice(0, 29) + "…" : s) : ""; };

  /* ---------- 泡泡選單：從瓶口冒出來，圍成一圈；「更多」再冒一圈 ---------- */
  const CX = 190, CY = 246;  // 肚子的中心（視窗裡的座標）
  const spot = (i, n, r, from, to) => { const a = ((n === 1 ? (from + to) / 2 : from + ((to - from) * i) / (n - 1)) * Math.PI) / 180; return [CX + Math.cos(a) * r, CY - Math.sin(a) * r]; };
  function bubbles(keys, r, out, delay) {
    return keys.map((key, i) => { const [x, y] = spot(i, keys.length, r, out ? 189 : 196, out ? -9 : -16); return '<button type="button" role="menuitem" data-k="' + esc(key) + '" data-x="' + x.toFixed(1) + '" data-y="' + y.toFixed(1) + '" aria-label="' + esc(PR.spName(key, cfg.tools)) + '" class="bb' + (out ? " o" : "") + (key === S.first ? " first" : "") + '" style="left:' + x.toFixed(1) + "px;top:" + y.toFixed(1) + "px;--fx:" + (CX - x).toFixed(1) + "px;--fy:" + (150 - y).toFixed(1) + "px;--d:" + (delay + i * 20) + 'ms;--w:' + (i % 3) + '"><i></i>' + PR.spIco(key, cfg.tools) + "</button>"; }).join("");
  }
  function draw() {
    const set = PR.spTools(S.kind); if (S.clip && !S.text) set.main.unshift("paste"); const mine = S.text ? (cfg.tools || []).map((x) => "u:" + x.id) : []; S.first = S.text ? PR.spFirst(S.kind) : "";
    ring.innerHTML = bubbles(set.main.concat(set.more.length || mine.length ? ["more"] : []), 108, false, 0) + (S.more ? bubbles(mine.concat(set.more).slice(0, 12), 163, true, 30) : ""); ring.classList.toggle("dim", S.more); hits();
  }
  async function open(p) {
    S.more = false; S.text = (p && p.text) || ""; S.how = (p && p.how) || "none"; S.clip = !!(p && p.clip); S.kind = PR.spKind(S.text); S.open = true; pet.classList.add("open"); draw(); k.hold(S.text ? "lens" : ""); k.mood("idle"); say(rest() || (p && p.trusted === false ? t("複製文字後再按一次") : t("未選取文字")), S.text ? 0 : 2600);
    if (S.text) api("/api/sprite/act", { op: "warm" }).catch(() => 0);
  }
  function close(pop) {
    if (!S.open) return; S.open = S.more = false; pet.classList.remove("open"); k.hold(""); say("");
    ring.querySelectorAll("button").forEach((b) => { b.classList.add(pop === b ? "burst" : "gone"); }); setTimeout(() => { if (!S.open) ring.innerHTML = ""; }, 240); hits(); call("menu", false);
  }
  async function toggle() { if (S.open) return close(); if (S.timer) return stopTimer(true); k.hop(); call("menu", true); open(await call("pick")); }

  ring.addEventListener("pointerover", (e) => { const b = e.target.closest("button"); if (b) say(b.dataset.say || PR.spName(b.dataset.k, cfg.tools), 0, "name"); });
  ring.addEventListener("pointerout", (e) => { if (!e.relatedTarget || !e.relatedTarget.closest || !e.relatedTarget.closest("#ring button")) say(rest()); });
  ring.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) go(b.dataset.k, b); });
  async function go(key, b) {
    if (key === "more") { S.more = !S.more; k.hop(); return draw(); }
    if (key === "paste") { const s = await call("clip-text"); return s ? (k.hop(), open({ text: s, how: "clipboard" })) : say(t("剪貼簿沒有文字"), 2200, "bad"); }
    if (/^t:/.test(key)) { close(b); return startTimer(+key.slice(2)); }
    if (key === "timer") { S.more = false; ring.innerHTML = bubbles(["t:5", "t:15", "t:25", "t:45", "t:60"], 108, false, 0); ring.querySelectorAll("button").forEach((x) => { const n = +x.dataset.k.slice(2); x.classList.add("num"); x.dataset.say = t("{n} 分鐘", { n }); x.lastElementChild.outerHTML = "<b>" + n + "</b>"; }); ring.classList.remove("dim"); return hits(); }
    close(b);
    if (key === "shot") return call("shot"); if (key === "home") return call("main", ""); if (key === "gear") return call("main", "sprite"); if (key === "hide") return call("nap", 60); if (key === "quit") return call("quit");
    if (key === "cards") return call("open", { mode: "cards" });
    if (key === "sheet") { if (!S.text) return call("main", "sheet"); try { await api("/api/sprite/act", { op: "sheet", text: S.text }); k.mood("done", 1400); k.pop(); note(t("已存成快速記事")); } catch (x) { fail(x); } return; }
    call("open", { mode: key, text: S.text, how: S.how });
  }
  const note = (s) => say(s, 2200), fail = (x) => { k.mood("oops", 1800); say(x.message || String(x), 3200, "bad"); };

  /* ---------- 滑鼠：點、拖、丟 ---------- */
  host.addEventListener("pointerdown", (e) => { if (e.button === 2) return; host.setPointerCapture(e.pointerId); S.drag = { x: e.screenX, y: e.screenY, on: false, lx: e.screenX, ly: e.screenY }; });
  host.addEventListener("pointermove", (e) => {
    const d = S.drag; if (!d) return; if (!d.on) { if (Math.hypot(e.screenX - d.x, e.screenY - d.y) < 5) return; d.on = true; close(); call("drag", "start"); pet.classList.add("held"); k.mood("wow"); }
    const dx = e.screenX - d.lx, now = performance.now(); call("drag", "move"); k.shove(dx, e.screenY - d.ly); d.lx = e.screenX; d.ly = e.screenY;
    if (Math.abs(dx) > 5 && Math.sign(dx) !== d.dir) { d.dir = Math.sign(dx); d.turns = (d.turns || []).filter((x) => now - x < 1300).concat(now); if (d.turns.length > 3) k.fizz(d.turns.length / 9); if (d.turns.length > 8) { d.turns = []; k.fizz(0); k.pop(); k.mood("dizzy", 2600); } }  // 搖太多下：冒泡，最後把軟木塞彈出去
  });
  const up = () => { const d = S.drag; S.drag = null; if (!d) return; if (!d.on) return toggle(); k.fizz(0); pet.classList.remove("held"); call("drag", "end"); if (k.state !== "dizzy") k.mood(S.asleep ? "sleep" : "idle"); k.land(); };
  host.addEventListener("pointerup", up); host.addEventListener("pointercancel", up);
  host.addEventListener("contextmenu", (e) => { e.preventDefault(); if (S.open) return close(); k.hop(); call("menu", true); open({ text: "" }); });
  host.addEventListener("dblclick", () => { close(); call("main", ""); });
  addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });

  /* ---------- 把東西丟給他：PDF 匯入，圖片、文字打開面板 ---------- */
  addEventListener("dragover", (e) => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; if (!S.hungry) { S.hungry = true; pet.classList.add("hungry"); k.mood("wow"); } }); const full = () => { if (S.hungry) { S.hungry = false; pet.classList.remove("hungry"); k.mood("idle"); } }; addEventListener("dragleave", (e) => { if (!e.relatedTarget) full(); });
  addEventListener("drop", async (e) => {
    e.preventDefault(); full(); const f = [...e.dataTransfer.files], text = (e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain") || "").trim(), pdf = f.filter((x) => /pdf$/i.test(x.type) || /\.pdf$/i.test(x.name)), img = f.find((x) => /^image\//.test(x.type)); k.land();
    try {
      if (pdf.length) { k.mood("think"); say(t("匯入中")); let id = ""; for (const x of pdf) { const d = await api("/api/import?translate=0&name=" + encodeURIComponent(x.name), x, "application/pdf"); id = d.id || id; } k.mood("done", 1800); k.pop(); note(pdf.length > 1 ? t("已匯入 {n} 份文件", { n: pdf.length }) : t("已加入文獻庫")); if (pdf.length === 1 && id) call("main", "/read/" + id); return; }
      if (img) { const r = new FileReader(); r.onload = () => call("open", { mode: "look", image: r.result }); r.readAsDataURL(img.type === "image/png" || img.type === "image/jpeg" || img.type === "image/webp" ? img : await toPng(img)); return; }
      if (text) return call("open", { mode: "pick", text, how: "drop" }); if (f.length) { k.mood("oops", 1600); say(t("不支援這個檔案格式"), 2600, "bad"); }
    } catch (x) { fail(x); }
  });
  const toPng = async (f) => { const b = await createImageBitmap(f), c = new OffscreenCanvas(b.width, b.height); c.getContext("2d").drawImage(b, 0, 0); return c.convertToBlob({ type: "image/png" }); };

  /* ---------- 專注計時：液體慢慢流光；時間到就沸騰、軟木塞彈開 ---------- */
  const mmss = (s) => String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(Math.floor(s % 60)).padStart(2, "0");
  function startTimer(min) { const total = min * 60000, end = Date.now() + total; clearInterval(S.timer && S.timer.h); S.timer = { end, total, h: setInterval(tickTimer, 1000) }; pet.classList.add("timing"); k.mood("idle"); tickTimer(); hits(); }
  function tickTimer() { const T = S.timer; if (!T) return; const left = T.end - Date.now(); k.level(Math.max(0.06, 0.84 * (left / T.total))); say(mmss(Math.max(0, left) / 1000), 0, "clock"); if (left <= 0) { stopTimer(); k.mood("done", 5200); k.pop(); setTimeout(() => k.pop(), 1300); say(t("時間到"), 6000); chime(); } }
  function stopTimer(ask) { const T = S.timer; if (!T) return; clearInterval(T.h); S.timer = null; pet.classList.remove("timing"); k.level(null); if (ask) say(t("已停止計時"), 1600); }
  function chime() { try { const a = new AudioContext(), g = a.createGain(); g.connect(a.destination); g.gain.value = 0.16; [659.3, 830.6, 987.8].forEach((f, i) => { const o = a.createOscillator(), e = a.createGain(); o.type = "triangle"; o.frequency.value = f; o.connect(e); e.connect(g); const n = a.currentTime + i * 0.17; e.gain.setValueAtTime(0.0001, n); e.gain.exponentialRampToValueAtTime(1, n + 0.02); e.gain.exponentialRampToValueAtTime(0.0001, n + 0.9); o.start(n); o.stop(n + 1); }); setTimeout(() => a.close(), 2200); } catch (_) { /* 沒有聲音裝置 */ } }

  /* ---------- 視窗那邊傳來的 ---------- */
  let talkT = 0;
  function mood(m) {
    if (m.m === "word") { clearTimeout(talkT); const n = Math.max(2, m.n || 4); let i = 0; const go = () => { k.mouth(i % 2 ? 0.12 : 0.4 + Math.random() * 0.6); if (++i < n) talkT = setTimeout(go, Math.max(45, Math.min(110, (m.d || 300) / n))); else k.mouth(0.08); }; return go(); }
    S.mood = m.m; if (m.hold != null) k.hold(m.hold); k.mood(m.m, m.ms || 0); if (m.m === "done") k.pop(); if (m.say) say(m.say, 2400);
  }
  function on(m) {
    if (m.k === "look") return k.look(m.x, m.y); if (m.k === "over") { S.over = m.on; pet.classList.toggle("over", m.on); if (m.on && !S.open && !S.drag && S.asleep) k.mood("idle"); if (!m.on && S.open) later(); else clearTimeout(S.leave); return; }
    if (m.k === "place") { S.edge = m.edge; pet.dataset.edge = m.edge || ""; setTimeout(hits, 320); return hits(); } if (m.k === "hop") { k.hop(); return k.shove(m.vx, -6); } if (m.k === "land") return k.land(); if (m.k === "slide") { k.shove(m.vx, m.vy); if (m.bump > 0.25) { k.land(); k.mood("oops", 700); } return; }
    if (m.k === "picked") { if (!S.open && !S.timer) { k.hop(); k.hold("lens"); k.mood("wow", 700); setTimeout(() => { if (!S.open) k.hold(""); }, 1600); } return; }
    if (m.k === "mood") return mood(m); if (m.k === "sleep") { S.asleep = m.on; if (!S.open && !S.timer) k.mood(m.on ? "sleep" : "idle"); return; } if (m.k === "config") return setup(m.cfg);
  }
  const later = () => { clearTimeout(S.leave); S.leave = setTimeout(() => close(), 1500); };  // 滑鼠離開一會兒：選單自己收起來

  /* ---------- 換成自己的圖 ---------- */
  async function look() { const own = cfg.char === "own"; pet.classList.toggle("own", own); if (!own) { if (custom) { custom.remove(); custom = null; } return; } if (!custom) { custom = document.createElement("img"); custom.id = "own"; custom.alt = ""; custom.draggable = false; host.append(custom); } custom.src = "/sprite/char?v=" + Date.now(); custom.onerror = () => { pet.classList.remove("own"); custom.remove(); custom = null; }; }
  function setup(c) { const was = cfg.char; cfg = c || {}; if (cfg.char !== was) look(); hits(); }
  async function start() { setup(await call("config")); await fresh(); if (D) D.on(on); hits(); k.wave(); }
  PR._pet = { S, k, open, close, go, startTimer, on, hits }; start();
})(window.PR = window.PR || {});
