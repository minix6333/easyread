/* 上課錄音：一邊聽一邊翻投影片、畫線、寫筆記，之後點任何一頁就聽得到那時候老師在講什麼。
   - 錄：工具盤的「錄音」。上面中間一顆小膠囊：紅點、時間、音量；可以暫停、標一下（★，之後在時間軸上看得到）。
     記著「幾分幾秒翻到第幾頁」；聲音一小段一小段存，中途關掉也不會不見（後端 audio.py）。
   - 聽：底下的播放器，時間軸一段一段是當時停在哪一頁；放的時候頁面自己跟著翻（可以關）。
     有錄到的頁，右上角有一顆 ▶；寫筆記的時間對得到錄音的，筆記的選單裡也有「聽那時候」。
   PR.recSpans、PR.recAt 是純函式（tests/test_record.cjs）。 */
(function (PR) {
  "use strict";
  /* marks：[[第幾秒, 第幾頁]…] → [{a, b, p}]（停在同一頁的併起來，不到一秒半就翻走的算經過，併進後面那一頁） */
  PR.recSpans = function (marks, dur) {
    const out = [];
    marks.forEach(([t, p], i) => {
      const end = i + 1 < marks.length ? marks[i + 1][0] : Math.max(dur || 0, t), last = out[out.length - 1];
      if (end - t < 1.5 && i + 1 < marks.length) { if (!last) out.push({ a: t, b: end, p: marks[i + 1][1] }); else last.b = end; return; }
      if (last && last.p === p) last.b = end; else out.push({ a: last ? last.b : t, b: end, p });
    });
    return out;
  };
  /* 某個時刻（毫秒）錄到第幾秒；clock：[[幾點, 第幾秒]…]（開始、每次暫停後繼續各一筆）。那時沒在錄回 null */
  PR.recAt = function (rec, ms) {
    const c = rec.clock || [];
    for (let i = c.length - 1; i >= 0; i--) {
      if (ms < c[i][0]) continue;
      const t = c[i][1] + (ms - c[i][0]) / 1000, cap = i + 1 < c.length ? c[i + 1][1] : rec.dur;
      return t <= cap + 2 ? Math.min(t, cap) : null;
    }
    return null;
  };
  if (typeof document === "undefined" || !document.body || !PR.$ || !PR.$(".pv-scroll")) return;
  const S = PR.state, body = document.body, server = () => PR.store.mode === "server", KEY = "easyread-rec";
  const mmss = (s) => (s >= 3600 ? Math.floor(s / 3600) + ":" + String(Math.floor(s / 60) % 60).padStart(2, "0") : String(Math.floor(s / 60))) + ":" + String(Math.floor(s) % 60).padStart(2, "0");
  const post = (b) => PR.api("/api/p/" + PR.pid + "/audio", { method: "POST", body: b });
  let items = null, loading = null, rec = null, live = null, play = null;
  const load = () => loading || (loading = PR.api("/api/p/" + PR.pid + "/audio").then((d) => (items = d.items || []), () => (items = [])));
  const nowPage = () => (PR.presenting && PR.presenting() && PR.$(".ps-page:not(.out)") ? +PR.$(".ps-page:not(.out)").dataset.n : PR.pdfPage ? PR.pdfPage() : 1);
  const nameOf = (r) => r.name || PR.shortTime(r.at);

  /* ---------- 錄 ---------- */
  PR.recording = () => !!rec;
  const elapsed = () => (rec ? rec.held + (rec.t0 ? (performance.now() - rec.t0) / 1000 : 0) : 0);
  const meta = () => ({ at: rec.at, dur: elapsed(), marks: rec.marks, clock: rec.clock, stars: rec.stars, name: rec.name });
  async function start() {
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true } }); }
    catch (e) { return PR.toast(e.name === "NotFoundError" ? PR.t("找不到麥克風") : PR.t("沒有麥克風的權限：到系統設定的「隱私權與安全性 → 麥克風」打開 FOLI"), null, 7000); }
    stopPlay();
    const type = ["audio/webm;codecs=opus", "audio/webm"].find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t));
    if (!type) { stream.getTracks().forEach((t) => t.stop()); return PR.toast(PR.t("這個瀏覽器不能錄音")); }
    const mr = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 40000 });
    rec = { id: PR.uid("r").replace(/[^a-z0-9]/g, "").slice(0, 20), mr, stream, at: PR.nowIso(), t0: performance.now(), held: 0, marks: [[0, nowPage()]], clock: [[Date.now(), 0]], stars: [], size: 0, queue: Promise.resolve(), name: "", saved: 0 };
    const me = rec;
    mr.ondataavailable = (e) => { if (e.data && e.data.size) me.queue = me.queue.then(() => send(me, e.data)); };
    mr.start(3000);
    try { const ac = new AudioContext(), an = ac.createAnalyser(); an.fftSize = 256; ac.createMediaStreamSource(stream).connect(an); me.ac = ac; me.an = an; me.buf = new Uint8Array(an.frequencyBinCount); } catch (e) { /* 看不到音量而已 */ }
    draw(); tick();
    PR.emit("tools");
  }
  async function send(me, blob) {  // 一小段：後端說大小對不上就照它的補（重送不會重複）
    const buf = await blob.arrayBuffer();
    for (let i = 0; i < 40; i++) {
      try {
        const r = await fetch("/api/p/" + PR.pid + "/audio?id=" + me.id + "&at=" + me.size, { method: "POST", headers: { "X-Token": PR.token || "", "Content-Type": "application/octet-stream" }, body: buf }), d = await r.json();
        if (!r.ok) throw new Error(d.error || "HTTP " + r.status);
        if (d.again) { if (d.size === me.size + buf.byteLength) { me.size = d.size; return; } me.size = d.size; continue; }
        me.size = d.size;
        if (rec === me && Date.now() - me.saved > 12000) { me.saved = Date.now(); post({ op: "note", id: me.id, meta: meta() }).catch(() => {}); }
        return;
      } catch (e) { await new Promise((r) => setTimeout(r, Math.min(8000, 400 * (i + 1)))); }  // 後端重開中：等一下再送
    }
  }
  function pause() {
    if (!rec) return;
    if (rec.t0) { rec.held = elapsed(); rec.t0 = 0; rec.mr.pause(); } else { rec.t0 = performance.now(); rec.clock.push([Date.now(), +rec.held.toFixed(1)]); rec.mr.resume(); }
    draw();
  }
  async function stop() {
    if (!rec) return;
    const me = rec, m = Object.assign(meta(), {}), done = new Promise((r) => { me.mr.onstop = r; });
    me.mr.stop(); me.stream.getTracks().forEach((t) => t.stop()); if (me.ac) me.ac.close().catch(() => {});
    rec = null; draw(); PR.emit("tools");
    await done; await me.queue;
    try {
      items = (await post({ op: "finish", id: me.id, meta: m })).items; loading = Promise.resolve(); chips();
      PR.toast(PR.t("錄好了：{t}", { t: mmss(m.dur) }), { label: PR.t("聽聽看"), fn: () => PR.playRec(me.id) }, 6000);
    } catch (e) { PR.toast(PR.t("錄音還在，但沒收好：{msg}", { msg: PR.esc(e.message) }), null, 6000); }
  }
  function star() { if (!rec) return; rec.stars.push(+elapsed().toFixed(1)); const b = live && live.querySelector('[data-rc="star"]'); if (b && b.animate) b.animate([{ transform: "scale(1)" }, { transform: "scale(1.5) rotate(18deg)" }, { transform: "scale(1)" }], { duration: 340, easing: "cubic-bezier(.3,1.6,.5,1)" }); PR.toast(PR.t("標起來了：{t}", { t: mmss(elapsed()) }), null, 1000); }
  let seenP = 0, seenT = 0;
  function tick() {
    if (!rec) return;
    const t = elapsed();
    if (rec.t0) { const p = nowPage(), last = rec.marks[rec.marks.length - 1]; if (p !== last[1]) { if (p !== seenP) { seenP = p; seenT = t; } else if (t - seenT > 0.9) { rec.marks.push([+seenT.toFixed(1), p]); seenP = 0; } } else seenP = 0; }
    if (live) {
      live.querySelector(".t").textContent = mmss(t);
      if (rec.an && rec.t0) { rec.an.getByteTimeDomainData(rec.buf); let m = 0; for (const v of rec.buf) m = Math.max(m, Math.abs(v - 128)); const k = Math.min(1, m / 60); PR.$$(".lv i", live).forEach((e, i) => { e.style.transform = "scaleY(" + (0.16 + k * [0.5, 0.85, 1, 0.75, 0.45][i] * (0.75 + Math.random() * 0.25)).toFixed(2) + ")"; }); }
    }
    setTimeout(tick, 120);
  }
  function draw() {
    body.classList.toggle("recording", !!rec);
    if (!rec) { if (live) { const l = live; live = null; l.classList.remove("open"); setTimeout(() => l.remove(), 260); } return; }
    if (!live) { live = PR.el("div", { class: "rec-live" }); body.append(live); requestAnimationFrame(() => live && live.classList.add("open")); }
    const b = (k, icon, title) => '<button data-rc="' + k + '" title="' + PR.esc(title) + '">' + PR.icon(icon, "sm") + "</button>";
    live.classList.toggle("held", !rec.t0);
    live.innerHTML = '<i class="dot"></i><span class="t">' + mmss(elapsed()) + '</span><span class="lv"><i></i><i></i><i></i><i></i><i></i></span>' + b("star", "star", PR.t("標一下：之後在時間軸上看得到")) + b("pause", rec.t0 ? "pause" : "play", rec.t0 ? PR.t("暫停") : PR.t("繼續")) + b("stop", "stopc", PR.t("停止，存起來"));
  }
  PR.toggleRecord = async function () {
    if (!server()) return;
    if (rec) return stop();
    await load();
    if (!items.length) return start();
    const b = PR.$('[data-act="tools"]');
    PR.menu(b && b.offsetParent ? b : { x: innerWidth / 2, y: 80 }, [{ label: PR.t("開始錄音"), icon: "mic", fn: start }, { head: PR.t("錄過的") }].concat(items.slice(0, 12).map((r) => ({ label: nameOf(r), count: mmss(r.dur), icon: "play", fn: () => PR.playRec(r.id) }))));
  };
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("[data-rc]");
    if (!b) return;
    e.stopPropagation();
    ({ star, pause, stop })[b.dataset.rc]();
  }, true);
  const canSleep = PR.canSleep;
  PR.canSleep = () => !rec && !(play && !play.au.paused) && (canSleep ? canSleep() : true);
  setTimeout(() => { const old = PR.canSleep; if (old && !old.rec) { PR.canSleep = () => !rec && !(play && !play.au.paused) && old(); PR.canSleep.rec = true; } }, 0);  // main.js 後面才設：再包一次，錄音中的分頁不能睡
  window.addEventListener("beforeunload", (e) => { if (rec) { post({ op: "note", id: rec.id, meta: meta() }).catch(() => {}); e.preventDefault(); e.returnValue = ""; } });

  /* ---------- 聽 ---------- */
  const st = Object.assign({ rate: 1, follow: true }, PR.ls.get(KEY, null) || {});
  PR.playRec = async function (id, t) {
    await load();
    const r = items.find((x) => x.id === id);
    if (!r) return;
    if (play && play.r.id === id) { play.au.currentTime = t || 0; play.au.play(); return drawPlay(); }
    stopPlay();
    const au = new Audio(), me = play = { r, au, spans: PR.recSpans(r.marks, r.dur), url: "", at: -1 };
    drawPlay();
    try { me.url = URL.createObjectURL(await (await fetch("/p/" + PR.pid + "/audio/" + id + ".webm")).blob()); } catch (e) { stopPlay(); return PR.toast(PR.t("這段錄音打不開")); }
    if (play !== me) return URL.revokeObjectURL(me.url);
    au.src = me.url; au.preservesPitch = true;
    await new Promise((ok) => { au.onloadedmetadata = ok; au.onerror = ok; });
    if (!isFinite(au.duration)) { await new Promise((ok) => { au.ondurationchange = () => isFinite(au.duration) && ok(); au.currentTime = 1e7; setTimeout(ok, 2500); }); au.ondurationchange = null; }  // 錄下來的 webm 沒寫總長：跳到最後讓它自己算
    if (isFinite(au.duration) && au.duration > 1) r.dur = au.duration;
    me.spans = PR.recSpans(r.marks, r.dur);
    au.currentTime = Math.min(t || 0, Math.max(0, r.dur - 0.5)); au.playbackRate = st.rate;
    au.ontimeupdate = moved; au.onplay = au.onpause = au.onended = drawPlay;
    au.play().catch(() => {});
    drawPlay();
  };
  let bar = null;
  function moved() {
    if (!play || !bar) return;
    const t = play.au.currentTime, d = play.r.dur || 1, i = play.spans.findIndex((s) => t >= s.a && t < s.b);
    bar.querySelector(".t").textContent = mmss(t);
    bar.querySelector(".rl-at").style.left = (t / d * 100).toFixed(3) + "%";
    bar.querySelector(".rl-done").style.transform = "scaleX(" + (t / d).toFixed(5) + ")";
    if (i !== play.at) {
      play.at = i;
      PR.$$(".rl-s", bar).forEach((e, k) => e.classList.toggle("on", k === i));
      if (i >= 0 && st.follow && !play.au.paused && PR.pdfMain && PR.pdfMain() && PR.pdfPage() !== play.spans[i].p) { PR.jumpedAt = Date.now(); PR.openPage(play.spans[i].p); }
    }
  }
  function drawPlay() {
    if (!play) { if (bar) { const b = bar; bar = null; b.classList.remove("open"); setTimeout(() => b.remove(), 260); } return; }
    const { r, au, spans } = play, d = r.dur || 1;
    if (!bar) { bar = PR.el("div", { class: "rec-bar wide" }); (PR.pdfMain && PR.pdfMain() ? PR.$("#pageview") : body).append(bar); requestAnimationFrame(() => bar && bar.classList.add("open")); }
    const b = (k, icon, title, cls) => '<button data-rp="' + k + '" class="' + (cls || "") + '" title="' + PR.esc(title) + '">' + PR.icon(icon, "sm") + "</button>";
    bar.innerHTML = b("back", "back10", PR.t("倒退 10 秒（←）")) + b("play", au.paused ? "play" : "pause", au.paused ? PR.t("播放") : PR.t("暫停"), "go") + b("fwd", "fwd10", PR.t("快轉 10 秒（→）")) + '<span class="t">' + mmss(au.currentTime || 0) + "</span>" +
      '<div class="rl"><div class="rl-bar">' + spans.map((s, i) => '<i class="rl-s' + (i % 2 ? " odd" : "") + '" style="left:' + (s.a / d * 100).toFixed(3) + "%;width:" + ((s.b - s.a) / d * 100).toFixed(3) + '%"></i>').join("") + '<i class="rl-done"></i></div>' + (r.stars || []).map((x) => '<i class="rl-star" style="left:' + (x / d * 100).toFixed(3) + '%"></i>').join("") + '<i class="rl-at"></i><div class="rl-tip"></div></div>' +
      '<span class="d">' + mmss(d) + '</span><button data-rp="rate" class="say-r" title="' + PR.esc(PR.t("播放速度")) + '">' + st.rate + "×</button>" + b("follow", "follow", st.follow ? PR.t("頁面跟著翻：開") : PR.t("頁面跟著翻：關"), st.follow ? "on" : "") + b("more", "more", PR.t("更多")) + b("close", "x", PR.t("關掉（Esc）"));
    play.at = -1; moved();
  }
  function stopPlay() { if (!play) return; const p = play; play = null; p.au.pause(); p.au.src = ""; if (p.url) URL.revokeObjectURL(p.url); drawPlay(); }
  PR.stopRec = stopPlay;
  document.addEventListener("click", async (e) => {
    if (!e.target.closest) return;
    const chip = e.target.closest(".pv-rec");
    if (chip) { e.stopPropagation(); return PR.playRec(chip.dataset.r, +chip.dataset.t); }
    const b = e.target.closest("[data-rp]");
    if (!b || !play) return;
    e.stopPropagation();
    const k = b.dataset.rp, au = play.au, r = play.r;
    if (k === "play") au.paused ? au.play() : au.pause();
    if (k === "back" || k === "fwd") { au.currentTime = Math.max(0, Math.min(r.dur, au.currentTime + (k === "fwd" ? 10 : -10))); moved(); }
    if (k === "close") stopPlay();
    if (k === "follow") { st.follow = !st.follow; PR.ls.set(KEY, st); drawPlay(); }
    if (k === "rate") PR.menu(b, [0.75, 1, 1.25, 1.5, 1.75, 2, 2.5].map((v) => ({ label: v + "×", checked: v === st.rate, fn: () => { st.rate = v; au.playbackRate = v; PR.ls.set(KEY, st); drawPlay(); } })));
    if (k === "more") PR.menu(b, [{ label: PR.t("改名"), icon: "edit", fn: async () => { const name = await PR.promptText({ title: PR.t("這段錄音叫什麼"), value: r.name || "", ok: PR.t("改名"), at: b, empty: true }); if (name != null) { items = (await post({ op: "rename", id: r.id, name })).items; r.name = name; } } },
      { label: PR.t("另存一份"), icon: "download", fn: () => { const a = PR.el("a", { href: play.url, download: nameOf(r).replace(/[\\/:*?"<>|]/g, "-") + ".webm" }); body.append(a); a.click(); a.remove(); } }, "-",
      { label: PR.t("刪掉這段錄音"), icon: "trash", danger: true, fn: async () => { if (!(await PR.confirm({ title: PR.t("刪掉這段錄音？"), body: PR.t("「{name}」，{t}。刪掉就找不回來了。", { name: nameOf(r), t: mmss(r.dur) }), ok: PR.t("刪掉"), danger: true, at: b }))) return; stopPlay(); items = (await post({ op: "delete", id: r.id })).items; chips(); } }]);
  }, true);
  /* 時間軸：點、拖都行；滑過去看得到那時在第幾頁 */
  const onLine = (e) => e.target.closest && e.target.closest(".rl");
  const timeAt = (el, x) => { const r = el.getBoundingClientRect(); return Math.max(0, Math.min(1, (x - r.left) / r.width)) * (play.r.dur || 0); };
  let drag = null;
  document.addEventListener("pointerdown", (e) => { const l = play && onLine(e); if (!l) return; e.preventDefault(); drag = l; l.setPointerCapture(e.pointerId); play.au.currentTime = timeAt(l, e.clientX); moved(); });
  document.addEventListener("pointermove", (e) => {
    const l = play && (drag || onLine(e));
    if (!l) return;
    const t = timeAt(l, e.clientX), s = play.spans.find((x) => t >= x.a && t < x.b), tip = l.querySelector(".rl-tip");
    if (drag) { play.au.currentTime = t; moved(); }
    if (tip) { const key = s ? s.p : 0; if (tip.dataset.p !== String(key)) { tip.dataset.p = key; tip.innerHTML = (s ? '<img alt="" src="' + PR.esc(PR.pageImg(s.p, 400)) + '">' : "") + "<b></b>"; } tip.querySelector("b").textContent = mmss(t) + (s ? " · p." + s.p : ""); tip.style.left = (t / (play.r.dur || 1) * 100).toFixed(2) + "%"; }
  });
  document.addEventListener("pointerup", () => { drag = null; });
  document.addEventListener("keydown", (e) => {
    if (!play || e.metaKey || e.ctrlKey || e.altKey || (e.target.closest && e.target.closest("textarea, input, [contenteditable]")) || (PR.speaking && PR.speaking())) return;
    if (e.key === "Escape") stopPlay();
    else if (e.key === "ArrowLeft" || e.key === "ArrowRight") { play.au.currentTime += e.key === "ArrowRight" ? 10 : -10; moved(); }
    else if (e.key === " ") play.au.paused ? play.au.play() : play.au.pause();
    else return;
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);

  /* ---------- 頁角的 ▶：這一頁有錄到 ---------- */
  function chips() {
    PR.$$(".pv-rec").forEach((e) => e.remove());
    if (!items || !items.length || !PR.pageNodes) return;
    const best = new Map();
    for (const r of items) for (const s of PR.recSpans(r.marks, r.dur)) { const len = s.b - s.a, o = best.get(s.p); if (len > 4 && (!o || r.at > o.at)) best.set(s.p, { id: r.id, t: s.a, at: r.at, len }); }
    best.forEach((o, p) => { const e = PR.pageNodes()[p - 1]; if (e) e.node.append(PR.el("button", { class: "pv-rec", "data-r": o.id, "data-t": o.t, title: PR.t("聽講這一頁的時候（{t}）", { t: mmss(o.t) }) }, PR.icon("play", "sm") + "<span>" + mmss(o.len) + "</span>")); });
  }
  PR.recChips = chips;
  /* 寫這則筆記時錄到哪：[錄音 id, 第幾秒]（筆記選單用；往前十秒，聽得到寫之前講的） */
  PR.recOfNote = function (n) {
    const ms = Date.parse((n || {}).created || "");
    if (!ms || !items) return null;
    for (const r of items) { const t = PR.recAt(r, ms); if (t != null) return [r.id, Math.max(0, t - 10)]; }
    return null;
  };
  PR.on("pages-built", () => { if (items) setTimeout(chips, 0); });
  if (server()) setTimeout(() => load().then(chips), 1500);
})(typeof window !== "undefined" && window.PR ? window.PR : globalThis.PR);
