/* 朗讀：整個程式共用的播放器。英文用神經網路語音（後端 easyread/voice，在這台電腦上跑，要先下載一次），中文和還沒下載的時候用系統的聲音。
     PR.voice.speak([{t: 文字, en: 是不是英文}], {rate, start(k), word(k, 起點, 長度), end(停掉的), error(訊息)}) → {stop, pause, resume}
                                end 的參數：唸完了沒有值；被別的朗讀（另一個喇叭、別的分頁）停掉是 true，這時候不要接著唸下一句
     PR.voice.stop()            停掉（別的分頁、別的視窗開始唸也會停）
     PR.voice.list("en")、now("en")、set("en", id)   有哪些聲音、現在用哪一個
     PR.voice.setup(元素)       下載英文語音的小視窗
     PR.sayHtml("ablation")     單字旁邊的喇叭；按一下唸，唸完再按一次放慢
   下一段在唸這一段的時候就先合成好；唸過的留著，再按一次馬上就有。 */
(function (PR) {
  "use strict";
  const t = (s, v) => PR.t(s, v), esc = (s) => PR.esc(String(s == null ? "" : s)), KEY = "easyread-speak", synth = window.speechSynthesis, CJK = /[぀-ヿ㐀-鿿豈-﫿]/g;
  const NEURAL = [["af_heart", "Heart", () => t("美式·女聲")], ["af_bella", "Bella", () => t("美式·女聲")], ["am_michael", "Michael", () => t("美式·男聲")], ["am_fenrir", "Fenrir", () => t("美式·男聲")], ["bf_emma", "Emma", () => t("英式·女聲")], ["bm_george", "George", () => t("英式·男聲")]];
  const pref = () => Object.assign({ rate: 1, zh: "", en: "" }, PR.ls.get(KEY, null) || {}), keep = (o) => PR.ls.set(KEY, Object.assign(pref(), o));
  const V = PR.voice = { state: null, pref, keep };
  const isEn = (s) => ((String(s).match(CJK) || []).length <= String(s).length * 0.12);

  /* ---------- 英文語音裝好了沒 ---------- */
  let asking = null;
  let asked = 0; V.refresh = () => (asked = Date.now(), asking) || (asking = PR.api("/api/voice", { method: "POST", body: {} }).then((d) => (V.state = d), () => (V.state = V.state || { supported: false, ready: false })).finally(() => { asking = null; }));
  V.ready = () => !!(V.state && V.state.ready);

  /* ---------- 聲音 ---------- */
  const GOOD = /premium|enhanced|natural|siri|neural|優質|增強/i, SILLY = /^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox|Junior|Ralph|Fred|Kathy|Eddy|Flo|Grandma|Grandpa|Reed|Rocko|Sandy|Shelley)/;
  function system(lang) {
    const want = lang === "zh" ? ((((PR.state && PR.state.paper) || {}).meta || {}).target === "zh" ? ["zh-CN", "zh-TW", "zh-HK"] : ["zh-TW", "zh-CN", "zh-HK"]) : ["en-US", "en-GB", "en-AU", "en-IN"];
    const rank = (v) => { const k = want.indexOf(v.lang.replace("_", "-")); return (k < 0 ? 9 : k) * 10 + (GOOD.test(v.name) ? 0 : /Samantha|Meijia|Mei-Jia|美佳|Hanhan|Yating|Zira|Aria|Jenny|Daniel/i.test(v.name) ? 2 : 4); };
    const all = (synth ? synth.getVoices() : []).filter((v) => v.lang.toLowerCase().startsWith(lang)), good = all.filter((v) => !SILLY.test(v.name));
    return (good.length ? good : all).sort((a, b) => rank(a) - rank(b));
  }
  V.list = (lang) => (lang === "en" && V.ready() ? NEURAL.map(([id, name, note]) => ({ id, name, note: note(), neural: true })) : []).concat(system(lang).slice(0, lang === "en" && V.ready() ? 3 : 12).map((v) => ({ id: v.voiceURI, name: v.name.replace(/\s*\(.*?\)\s*$/, "") + (GOOD.test(v.name) ? " ✦" : ""), note: t("系統"), sys: v })));
  V.now = (lang) => { const l = V.list(lang), p = pref()[lang]; return l.find((v) => v.id === p) || l[0] || null; };
  V.set = (lang, id) => { keep({ [lang]: id }); if (PR.emit) PR.emit("voice"); };

  /* ---------- 合成好的聲音 ---------- */
  const got = new Map();
  function fetchWav(text, voice, speed) {
    const k = voice + "|" + speed + "|" + text; if (got.has(k)) { const p = got.get(k); got.delete(k); got.set(k, p); return p; }
    const p = fetch("/api/voice/say", { method: "POST", headers: { "Content-Type": "application/json", "X-Token": PR.token || "" }, body: JSON.stringify({ text, voice, speed }) }).then(async (r) => { if (!r.ok) throw new Error(((await r.json().catch(() => 0)) || {}).error || t("無法朗讀")); return URL.createObjectURL(await r.blob()); });
    got.set(k, p); p.catch(() => got.delete(k));
    if (got.size > 48) { const [old, u] = got.entries().next().value; got.delete(old); u.then((x) => setTimeout(() => URL.revokeObjectURL(x), 60000), () => 0); }
    return p;
  }
  /* 唸到第幾個字：合成的聲音沒有附時間，照每個字的長短和標點估（差零點一秒左右，標示用夠了） */
  V.marks = function (text, dur) {
    const w = []; let sum = 0;
    for (const m of String(text).matchAll(/\S+/g)) { const n = m[0].replace(/[^\p{L}\p{N}]/gu, "").length; w.push([m.index, m[0].length, sum]); sum += 1.3 + Math.pow(n, 0.92) + (/[,;:]["')]*$/.test(m[0]) ? 4 : /[.!?]["')]*$/.test(m[0]) ? 8 : 0); }
    const end = Math.max(0.1, dur - 0.16), last = /[.!?]["')]*\s*$/.test(text) ? 8 : 0, k = end / Math.max(1, sum - last); return w.map(([i, n, s]) => [i, n, 0.03 + s * k]);
  };

  V.warm = (x, rate) => { const v = x && x.en && V.ready() && V.now("en"); if (v && v.neural) fetchWav(String(x.t).trim(), v.id, Math.min(1.5, Math.max(0.5, Math.min(3, rate || pref().rate || 1)))).catch(() => 0); };

  /* ---------- 播放 ---------- */
  let now = null; const bus = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("foli-voice") : null, me = Math.random().toString(36).slice(2);
  if (bus) bus.onmessage = (e) => { if (e.data === "ready") return V.refresh().then(() => { if (PR.emit) PR.emit("voice"); draw(); }); if (e.data !== me && now) now.stop(true); };  // ready：別的視窗下載好了，這裡也換成新的聲音
  V.stop = () => { if (now) now.stop(true); };
  V.speaking = () => !!now;
  V.speak = function (list, o) {
    V.stop(); o = o || {}; const h = { k: -1, off: false, paused: false }; let au = null, raf = 0; now = h; if (bus) bus.postMessage(me);
    const rate = Math.max(0.5, Math.min(3, o.rate || pref().rate || 1)), clean = list.map((x) => ({ t: String(x.t || "").trim(), en: x.en == null ? isEn(x.t) : x.en })), over = (fn, a) => { if (h.off) return; h.off = true; cancelAnimationFrame(raf); if (now === h) now = null; if (fn) fn(a); };
    const neural = (x) => { const v = x.en && V.ready() && V.now("en"); return v && v.neural ? v.id : ""; }, speed = Math.min(1.5, rate), wav = (x) => fetchWav(x.t, neural(x), speed);
    async function one() {
      h.k++; const x = clean[h.k]; if (!x) return over(o.end); if (!x.t) return one();
      if (neural(x)) {
        let url; try { url = await wav(x); } catch (e) { return h.off ? 0 : over(o.error || ((m) => PR.toast(m)), e.message); } if (h.off) return;
        const nx = clean[h.k + 1]; if (nx && nx.t && neural(nx)) wav(nx).catch(() => 0);
        au = new Audio(url); au.playbackRate = rate / speed; let ws = null, at = -1; const k = h.k;
        au.onended = () => { cancelAnimationFrame(raf); if (!h.off) one(); }; au.onerror = () => over(o.error || ((m) => PR.toast(m)), t("無法朗讀"));
        au.onplaying = () => { if (!o.word) return; cancelAnimationFrame(raf); const tick = () => { if (h.off || h.paused) return; if (!ws && au.duration) ws = V.marks(x.t, au.duration); if (ws) { let j = at < 0 ? 0 : at; while (j + 1 < ws.length && ws[j + 1][2] <= au.currentTime) j++; if (j !== at) { at = j; o.word(k, ws[j][0], ws[j][1]); } } raf = requestAnimationFrame(tick); }; raf = requestAnimationFrame(tick); };
        if (o.start) o.start(k); if (h.paused) return; return au.play().catch((e) => { if (!h.off && e.name !== "AbortError") over(o.error || ((m) => PR.toast(m)), t("無法朗讀")); });
      }
      if (!synth) return over(o.error || ((m) => PR.toast(m)), t("這台電腦沒有可用的語音"));
      const u = new SpeechSynthesisUtterance(x.t), v = V.now(x.en ? "en" : "zh"), k = h.k; au = null; if (v && v.sys) { u.voice = v.sys; u.lang = v.sys.lang; } else u.lang = x.en ? "en-US" : "zh-TW"; u.rate = rate;
      u.onboundary = (e) => { if (!h.off && o.word && (!e.name || e.name === "word")) o.word(k, e.charIndex, e.charLength || 0); }; u.onend = () => { if (!h.off && h.k === k) one(); }; u.onerror = (e) => { if (!h.off && !/interrupted|canceled/.test(e.error || "")) over(o.error || ((m) => PR.toast(m)), t("無法使用此語音")); };
      if (o.start) o.start(k); synth.cancel(); synth.speak(u);
    }
    h.stop = (told) => { if (h.off) return; if (au) { au.pause(); au.onended = null; } else if (synth) synth.cancel(); over(told ? o.end : null, true); };
    h.pause = () => { h.paused = true; if (au) au.pause(); else if (synth) synth.pause(); }; h.resume = () => { h.paused = false; if (au) au.play().catch(() => 0); else if (synth) synth.resume(); };
    const go = () => { if (!h.off) one(); };
    const S = V.state, stale = !S || (!S.ready && S.supported !== false && Date.now() - asked > 15000);  // 上次問的時候還沒下載好：再問一次
    if (clean.some((x) => x.en) && stale) V.refresh().then(go); else go();
    if (clean.some((x) => x.en)) setTimeout(() => V.nudge(), 0);
    return h;
  };
  addEventListener("pagehide", () => V.stop());

  /* ---------- 還沒下載：用系統的聲音唸，並提供下載 ---------- */
  let told = false;
  V.nudge = () => { const s = V.state; if (told || !s || !s.supported || s.ready || s.busy || PR.ls.get("foli-voice-no", 0) > Date.now()) return; told = true; PR.toast(t("目前使用系統語音，可下載自然的英文語音（{n} MB）", { n: Math.round(s.total / 1e6) }), { label: t("下載"), fn: () => V.setup() }, 9000); PR.ls.set("foli-voice-no", Date.now() + 3 * 864e5); };
  let box = null, timer = 0;
  V.setup = async function () {
    await V.refresh(); if (box) return;
    box = PR.el("div", { class: "vo-card", role: "dialog", "aria-label": t("英文語音") }); document.body.append(box); draw(); requestAnimationFrame(() => box && box.classList.add("open")); poll();
  };
  const hide = () => { clearTimeout(timer); if (!box) return; const b = box; box = null; b.classList.remove("open"); setTimeout(() => b.remove(), 260); };
  const poll = () => { clearTimeout(timer); timer = setTimeout(async () => { if (!box) return; const was = V.state.busy; await V.refresh(); draw(); if (was && V.ready()) { if (bus) bus.postMessage("ready"); if (PR.emit) PR.emit("voice"); V.speak([{ t: "Your new voice is ready.", en: true }]); } poll(); }, V.state && V.state.busy ? 500 : 2500); };
  const op = (k) => PR.api("/api/voice", { method: "POST", body: { op: k } }).then((d) => { V.state = d; draw(); poll(); }, (e) => PR.toast(esc(e.message)));
  V.op = op;
  /* 聲音的清單：設定頁和這個小視窗共用 */
  V.html = function () {
    const s = V.state || {}, mb = (n) => Math.round(n / 1e6), p = s.total ? s.have / s.total : 0, v = V.now("en");
    if (s.supported === false) return '<p class="vo-n">' + t("這個版本沒有語音元件，使用系統語音") + "</p>";
    if (!s.ready) return '<div class="vo-dl"><span class="vo-w' + (s.busy ? " on" : "") + '">' + "<i></i>".repeat(5) + '</span><div><b>' + t("自然的英文語音") + "</b><span>" + (s.busy ? mb(s.have) + " / " + mb(s.total) + " MB" : t("{n} MB，下載後在這台電腦上執行，不需連網", { n: mb(s.total || 95e6) })) + "</span>" + (s.error ? "<em>" + esc(s.error) + "</em>" : "") + '</div><button type="button" class="btn' + (s.busy ? "" : " accent") + '" data-vo="' + (s.busy ? "cancel" : "download") + '">' + (s.busy ? t("取消") : s.have > 1e6 ? t("繼續下載") : t("下載")) + '</button><i class="vo-p" style="--p:' + p.toFixed(4) + '"></i></div>';
    return '<div class="vo-l">' + NEURAL.map(([id, name, note]) => '<button type="button" data-vo="use" data-v="' + id + '" class="' + (v && v.id === id ? "on" : "") + '"><span class="vo-w">' + "<i></i>".repeat(4) + "</span><b>" + name + "</b><small>" + note() + "</small></button>").join("") + "</div>";
  };
  const draw = () => { if (box) box.innerHTML = '<header><b>' + t("英文語音") + '</b><button type="button" data-vo="x" title="' + t("關閉") + '" aria-label="' + t("關閉") + '">' + PR.icon("x", "sm") + "</button></header>" + V.html(); document.querySelectorAll("[data-voice-panel]").forEach((e) => { e.innerHTML = V.html(); }); };
  V.draw = draw; V.watch = () => { draw(); poll0(); };
  let t0 = 0; const poll0 = () => { clearTimeout(t0); if (!document.querySelector("[data-voice-panel]")) return; t0 = setTimeout(async () => { const was = V.state && V.state.busy; await V.refresh(); if (was && V.ready() && bus) bus.postMessage("ready"); if (was || (V.state || {}).busy) draw(); poll0(); }, V.state && V.state.busy ? 600 : 3000); };
  const SAMPLE = "The model learns which features matter, and then it puts them together.";

  /* ---------- 單字旁邊的喇叭 ---------- */
  PR.sayHtml = (word, cls) => '<button type="button" class="say-b' + (cls ? " " + cls : "") + '" data-saywd="' + esc(word) + '" title="' + t("朗讀（再按一次放慢）") + '" aria-label="' + t("朗讀") + '">' + PR.icon("volume", "sm") + "</button>";
  /* 卡片的正面可能有音標、中文、記號：只留英文的部分來唸 */
  PR.voiceText = (s) => { const x = String(s || "").split("\n").map((l) => l.replace(/[*_`#>$|]/g, " ").trim()).filter((l) => /[A-Za-z]{2}/.test(l) && !/^\/.*\/$/.test(l)); return (isEn(x.join(" ")) ? x : x.map((l) => (l.match(/[A-Za-z][A-Za-z0-9 ,.'’()-]*/g) || []).join(", "))).join(". ").slice(0, 600); };
  let lastB = { w: "", at: 0, slow: false };
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("[data-saywd], [data-vo]"); if (!b) return; e.preventDefault(); e.stopPropagation();
    if (b.dataset.saywd != null) {
      const w = b.dataset.saywd; if (w.length > 40 && b.classList.contains("on") && V.speaking()) return V.stop();  // 唸的是一長段：再按一次是停
      const slow = lastB.w === w && Date.now() - lastB.at < 9000 && !lastB.slow; lastB = { w, at: Date.now(), slow };
      document.querySelectorAll(".say-b.on").forEach((x) => x.classList.remove("on")); b.classList.add("on"); const end = () => b.classList.remove("on"); return V.speak([{ t: w, en: isEn(w) }], { rate: slow ? 0.62 : 1, end, error: (m) => { end(); PR.toast(m); } });
    }
    const k = b.dataset.vo; if (k === "x") return hide(); if (k === "use") { V.set("en", b.dataset.v); draw(); const n = document.querySelector('[data-vo="use"][data-v="' + b.dataset.v + '"]'); if (n) n.classList.add("say"); return V.speak([{ t: SAMPLE, en: true }], { rate: 1, end: () => document.querySelectorAll(".vo-l .say").forEach((x) => x.classList.remove("say")) }); }
    op(k);
  }, true);
  if (synth) synth.addEventListener && synth.addEventListener("voiceschanged", () => { if (PR.emit) PR.emit("voice"); });

  /* 選聲音的選單（朗讀列、講稿）：換了馬上用新的聲音唸 */
  PR.voiceMenu = function (at, lang, then) {
    const now = V.now(lang), l = V.list(lang), more = lang === "en" && V.state && V.state.supported && !V.state.ready;
    PR.menu(at, [{ head: lang === "zh" ? t("中文的聲音") : t("英文的聲音") }].concat(l.length ? l.map((v) => ({ label: esc(v.name), count: esc(v.note), checked: v === now || (now && v.id === now.id), fn: () => { V.set(lang, v.id); if (then) then(); } })) : [{ label: t("系統裡沒有這種語言的聲音"), disabled: true }], more ? ["-", { label: t("下載自然的英文語音…"), icon: "download", fn: () => V.setup() }] : []));
  };

  /* 以前的名字（講稿、導覽用） */
  PR.voicesOf = V.list; PR.voiceFor = V.now; PR.setVoice = V.set;
})(window.PR);
