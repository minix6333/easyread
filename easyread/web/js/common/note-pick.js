/* 筆記的兩個小框：
   - PR.recordMemo({ at, upload(file)→src, onDone(src, 說明) })：錄一段語音放進筆記（區塊選單「錄音」）。按下去就開始，有音量、時間，可以暫停。
   - PR.pickDocPage(at, cb(網址, 說明))：挑文獻庫裡一份文件的某一頁，放進筆記變成一張卡片（點了打開那一頁）。左邊找文件、右邊看縮圖。
   還有滑過筆記裡的連結時跳出來的小預覽（文件的那一頁、另一份筆記的開頭）。 */
(function (PR) {
  "use strict";
  const t = PR.t, ic = (n) => PR.icon(n, "sm"), esc = PR.esc;
  const mmss = (s) => Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
  function float(at, html, cls) {  // 靠著 at 的小框；點外面、Esc 收
    const box = PR.el("div", { class: "popover np-float bk-keep " + (cls || "") }, html);
    document.body.append(box);
    if (at && at.getBoundingClientRect) { const v = at.getBoundingClientRect(); if (v.top < 60 || v.bottom > innerHeight - 40) at.scrollIntoView({ block: "center" }); }  // 那一塊在畫面外：先捲過去，框才不會跑到看不到的地方
    const r = at && at.getBoundingClientRect ? at.getBoundingClientRect() : { left: innerWidth / 2 - 150, right: innerWidth / 2, top: innerHeight / 3, bottom: innerHeight / 3 };
    const w = box.offsetWidth, h = box.offsetHeight;
    box.style.left = Math.max(10, Math.min(innerWidth - w - 10, r.left + 40)) + "px";
    box.style.top = Math.max(10, Math.min(innerHeight - h - 10, r.bottom + 8 + h > innerHeight - 10 ? r.top - h - 8 : r.bottom + 8)) + "px";
    if (PR.growFrom) PR.growFrom(box, r);
    requestAnimationFrame(() => box.classList.add("open"));
    return box;
  }
  const shut = (box) => { box.classList.remove("open"); setTimeout(() => box.remove(), 220); };

  /* ---------- 錄音 ---------- */
  PR.recordMemo = async function (o) {
    let stream;
    try { stream = await (PR.memoStream ? PR.memoStream() : navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })); } catch (e) { return PR.toast(t("無法使用麥克風，請在系統設定允許 FOLI 使用麥克風")); }
    const chunks = [], rec = new MediaRecorder(stream, { mimeType: "audio/webm;codecs=opus", audioBitsPerSecond: 48000 }), box = float(o.at, '<div class="memo"><button type="button" class="m-stop" data-m="ok" title="' + t("錄音完成") + '">' + ic("stop") + '</button><canvas width="260" height="56"></canvas><b>0:00</b><button type="button" data-m="pause" title="' + t("暫停") + '">' + ic("pause") + '</button><button type="button" data-m="x" title="' + t("捨棄") + '">' + ic("x") + "</button></div>", "is-memo");
    const d0 = new Date(), cap = () => (d0.getMonth() + 1) + "/" + d0.getDate() + " " + String(d0.getHours()).padStart(2, "0") + ":" + String(d0.getMinutes()).padStart(2, "0") + " · " + mmss(sec);
    // 錄的時候每隔幾秒在這台留一份（drafts.js）：關了分頁、當掉，下次打開這份筆記會放回來。錄得越長留得越疏（一次要寫整段）
    const draft = PR.drafts ? PR.drafts.start("memo") : null, whole = () => new Blob(chunks, { type: "audio/webm" });
    let size = 0, kept = performance.now();
    rec.ondataavailable = (e) => {
      if (!e.data.size) return;
      chunks.push(e.data); size += e.data.size;
      if (draft && performance.now() - kept > Math.max(3000, size / 250)) { kept = performance.now(); draft.keep({ blob: whole(), cap: cap() }); }
    };
    const ac = new AudioContext(), an = ac.createAnalyser(), buf = new Uint8Array(128), cv = box.querySelector("canvas"), x = cv.getContext("2d"), lv = [];
    an.fftSize = 256; ac.createMediaStreamSource(stream).connect(an);
    let sec = 0, last = performance.now(), raf = 0, tick = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const now = performance.now();
      if (rec.state === "recording") sec += (now - last) / 1000;
      last = now;
      if (now - tick < 60) return; tick = now;
      box.querySelector("b").textContent = mmss(sec);
      if (rec.state !== "recording") return;
      an.getByteTimeDomainData(buf); let m = 0; for (const v of buf) m = Math.max(m, Math.abs(v - 128)); lv.push(m / 128); if (lv.length > 52) lv.shift();
      x.clearRect(0, 0, 260, 56); x.fillStyle = getComputedStyle(box).getPropertyValue("--accent") || "#4b86da";
      lv.forEach((v, i) => { const h = Math.max(3, Math.min(50, v * 110)); x.beginPath(); x.roundRect(i * 5, 28 - h / 2, 3, h, 1.5); x.fill(); });
    };
    rec.start(1000); loop();
    const end = () => { cancelAnimationFrame(raf); stream.getTracks().forEach((k) => k.stop()); ac.close(); shut(box); };
    box.addEventListener("click", (e) => {
      const b = e.target.closest("[data-m]"); if (!b) return;
      if (b.dataset.m === "pause") { if (rec.state === "recording") rec.pause(); else rec.resume(); b.innerHTML = ic(rec.state === "paused" ? "play" : "pause"); box.classList.toggle("held", rec.state === "paused"); return; }
      if (b.dataset.m === "x") { rec.onstop = null; rec.ondataavailable = null; rec.stop(); if (draft) draft.done(); return end(); }
      rec.onstop = async () => {
        end();
        try {
          const src = await o.upload(new File([whole()], "memo.webm", { type: "audio/webm" }));
          if (src) o.onDone(src, cap());
          if (draft) draft.done();
        } catch (err) {  // 沒存進去：錄的還在草稿裡，下次打開這份筆記會放回來
          if (draft) { await draft.keep({ blob: whole(), cap: cap() }); draft.stop(); }
          PR.toast(PR.t("儲存失敗：{msg}", { msg: esc(err.message) }));
        }
      };
      rec.stop();
    });
  };

  /* ---------- 文件的一頁 ---------- */
  let lib = null, libAt = 0;
  const library = async () => { if (!lib || Date.now() - libAt > 60000) { lib = (await PR.api("/api/library")).items || []; libAt = Date.now(); } return lib; };
  const name = (p) => (PR.titles ? PR.titles(p).main : "") || p.title_zh || p.title_en || p.id;
  PR.pickDocPage = async function (at, cb) {
    const box = float(at, '<div class="dp"><div class="dp-l"><label class="dp-q">' + ic("search") + '<input placeholder="' + t("搜尋文件") + '" spellcheck="false"></label><div class="dp-list"></div></div><div class="dp-r"></div></div>', "is-dp");
    const q = box.querySelector("input"), list = box.querySelector(".dp-list"), pages = box.querySelector(".dp-r");
    let items = [], cur = null;
    try { items = await library(); } catch (e) { items = []; }
    const linked = new Set((PR.note && PR.note.st && PR.note.st.note && PR.note.st.note.papers) || []);
    const count = (p) => p.pages || p.page_count || p.n_pages || 0;
    const show = async (p) => {
      cur = p; list.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.id === p.id));
      let n = count(p);
      if (Array.isArray(n)) n = n.length;
      if (!n) { try { const m = await PR.api("/api/p/" + p.id); n = ((m.meta || m).pages || []).length; } catch (e) { n = 1; } }
      if (cur !== p) return;
      pages.innerHTML = Array.from({ length: n || 1 }, (_, i) => '<button type="button" data-p="' + (i + 1) + '"><img alt="" loading="lazy" decoding="async" src="/p/' + p.id + "/pages/page-" + String(i + 1).padStart(3, "0") + '.webp?w=1000&v=2"><em>' + (i + 1) + "</em></button>").join("");
      pages.scrollTop = 0;
    };
    const paint = () => { const w = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean), hit = items.filter((p) => { const s = [p.title_zh, p.title_en, p.authors, p.year].join(" ").toLowerCase(); return w.every((x) => s.includes(x)); }).sort((a, b) => (linked.has(b.id) ? 1 : 0) - (linked.has(a.id) ? 1 : 0)).slice(0, 60); list.innerHTML = hit.map((p) => '<button type="button" data-id="' + p.id + '"' + (cur && cur.id === p.id ? ' class="on"' : "") + "><b>" + esc(name(p)) + "</b><small>" + esc([p.authors, p.year].filter(Boolean).join(" · ").slice(0, 60)) + "</small></button>").join("") || '<p class="hint">' + t("沒有找到") + "</p>"; if (hit[0] && (!cur || !hit.includes(cur))) show(hit[0]); };
    q.addEventListener("input", paint);
    const close = () => { document.removeEventListener("mousedown", out, true); document.removeEventListener("keydown", key, true); shut(box); };
    const out = (e) => { if (!box.contains(e.target)) close(); }, key = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); close(); } else if (e.key === "Enter" && e.target === q && cur) { e.preventDefault(); const b = pages.querySelector("button"); if (b) b.click(); } };
    document.addEventListener("mousedown", out, true); document.addEventListener("keydown", key, true);
    box.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; if (b.dataset.id) return show(items.find((p) => p.id === b.dataset.id)); if (b.dataset.p) { close(); cb("/read/" + cur.id + "#page=" + b.dataset.p, name(cur)); } });
    paint(); q.focus();
  };

  /* ---------- 滑過連結：小預覽 ---------- */
  let card = null, timer = 0, on = null;
  const cache = new Map();
  const hide = () => { clearTimeout(timer); on = null; if (card) { const c = card; card = null; c.classList.remove("open"); setTimeout(() => c.remove(), 180); } };
  async function peek(a) {
    const m = /^\/(read|note)\/([\w-]+)(?:[?#](.*))?$/.exec(a.getAttribute("href") || a.dataset.href || "");
    if (!m) return;
    const page = +((m[3] || "").match(/page=(\d+)/) || [])[1] || 1, k = m[0];
    let h = cache.get(k);
    if (!h) {
      try {
        if (m[1] === "read") { const p = (await library()).find((x) => x.id === m[2]); if (!p) return; h = '<img alt="" src="/p/' + m[2] + "/pages/page-" + String(page).padStart(3, "0") + '.webp?w=1000&v=2"><div><b>' + esc(name(p)) + "</b><small>" + esc([p.authors, p.year].filter(Boolean).join(" · ").slice(0, 70)) + (page > 1 || /page=/.test(k) ? " · p." + page : "") + "</small></div>"; }
        else { const n = await PR.api("/api/notes/" + m[2]); const keep = PR.imageUrl; PR.imageUrl = (s) => "/n/" + m[2] + "/" + s; let body = ""; try { body = PR.mdBlocks(String(n.body || "").slice(0, 900)); } finally { PR.imageUrl = keep; } h = '<div class="pk-n"><b>' + (PR.tintIcon ? PR.tintIcon(n.icon, n.color, "notes") : "") + esc(n.title || t("未命名筆記")) + "</b><div>" + body + "</div></div>"; }
      } catch (e) { return; }
      cache.set(k, h); if (cache.size > 40) cache.delete(cache.keys().next().value);
    }
    if (on !== a || !a.isConnected) return;
    if (card) card.remove();
    card = PR.el("div", { class: "np-peek k-" + m[1] }, h);
    document.body.append(card);
    const r = a.getBoundingClientRect(), w = card.offsetWidth, ch = card.offsetHeight;
    card.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left)) + "px";
    card.style.top = (r.bottom + ch + 14 > innerHeight ? Math.max(8, r.top - ch - 8) : r.bottom + 8) + "px";
    requestAnimationFrame(() => card && card.classList.add("open"));
  }
  document.addEventListener("mouseover", (e) => {
    const a = e.target.closest && e.target.closest(".bk a.doclink, .bk a.rt-a, .ni-paper, .note-chip[href]");
    if (!a) { if (on) hide(); return; }
    if (a === on) return;
    hide(); on = a; timer = setTimeout(() => peek(a), 420);
  });
  addEventListener("scroll", () => { if (on) hide(); }, { passive: true, capture: true });
  document.addEventListener("mousedown", () => { if (on) hide(); }, true);
})(window.PR);
