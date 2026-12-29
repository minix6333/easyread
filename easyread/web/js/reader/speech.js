/* 朗讀：從正在看的地方（或選起來的那句）開始唸，唸到哪一句就亮哪一句、正在唸的那個字再亮一點，一頁唸完自己翻下一頁。R 開始／暫停。
   PDF、文章都行。中文用中文的聲音、英文用英文的，一句一句自己換；底下的小播放器可以上一句、下一句、調速度、換聲音。
   用的是系統內建的語音（speechSynthesis），不連網、不花錢。
   PR.speechSentences 是純函式（tests/test_speech.cjs）：一頁的行 → 一句一句，記著每個字對到頁面上的哪個字元。 */
(function (PR) {
  "use strict";
  const CJK = /[㐀-鿿豈-﫿぀-ヿ]/;
  /* lines：[{items:[字元編號或 -1（補的空格）], x0,y0,x1,y1}]（閱讀順序），chars：[[字, x0,y0,x1,y1]…]
     回傳 [{text, map}]，map[i]＝text 第 i 個字對到第幾個字元（-1＝補的空格） */
  PR.speechSentences = function (lines, chars) {
    const out = [];
    let t = "", map = [];
    const flush = () => {
      const a = t.search(/\S/);
      if (a >= 0) { const b = t.trimEnd().length, text = t.slice(a, b); if (/[\p{L}\p{N}]/u.test(text) && !/^[\d\s.–-]+$/.test(text)) out.push({ text, map: map.slice(a, b) }); }
      t = ""; map = [];
    };
    const put = (ch, i) => { for (const u of ch) { for (let k = 0; k < u.length; k++) map.push(i); t += u; } };
    let prev = null;
    for (const l of lines) {
      const s = l.items.map((i) => (i < 0 ? " " : chars[i][0])).join("").trim();
      if (!s) continue;
      if (prev) {
        const h = Math.max(1e-6, prev.y1 - prev.y0), hh = l.y1 - l.y0, bullet = /^[•·▪■◦○●‣–—*➢✓-]\s*\S/.test(s) || /^\(?\d{1,2}[.)]\s/.test(s);
        // 換段、換欄、標題（字大小不一樣）、清單的下一項：前一句到這裡為止
        if (bullet || l.y0 < prev.y0 - h || l.y0 - prev.y1 > h * 0.85 || Math.max(h, hh) / Math.min(h, hh) > 1.32) flush();
        else if (/[A-Za-z]-$/.test(t) && /^[a-z]/.test(s)) { t = t.slice(0, -1); map.pop(); }
        else if (t && !/\s$/.test(t) && !(CJK.test(t.slice(-1)) && CJK.test(s[0]))) { t += " "; map.push(-1); }
      }
      for (const i of l.items) {
        const ch = i < 0 ? " " : chars[i][0];
        if (/^[\u0000-\u001f\u00ad]$/.test(ch)) continue;
        // 句點後面接空白再接大寫（或中文句號）：一句。縮寫（e.g.、Fig.、et al.、一個字母）不算
        if (i >= 0 && /\S/.test(ch) && /[.!?]["')\]”’]?\s+$/.test(t) && /[A-Z0-9“"(\[㐀-鿿]/.test(ch) && !/(?:\b(?:e\.g|i\.e|cf|vs|al|Fig|Figs|Eq|Eqs|Sec|Tab|No|Dr|Mr|Ms|Prof|St|resp|approx)|\b[A-Z])\.\s+$/.test(t)) flush();
        put(ch, i);
        if (/[。！？；]/.test(ch)) flush();
        else if (t.length > 260 && /[,，、:：]/.test(ch)) flush();
      }
      prev = l;
    }
    flush();
    return out;
  };
  /* 第 at 個字開始的那個詞：[起, 訖) */
  PR.wordAt = function (text, at, len) {
    if (len) return [at, Math.min(text.length, at + len)];
    if (CJK.test(text[at] || "")) return [at, at + 1];
    let b = at;
    while (b < text.length && /[\p{L}\p{N}'’-]/u.test(text[b]) && !CJK.test(text[b])) b++;
    return [at, Math.max(at + 1, b)];
  };
  if (typeof document === "undefined" || !document.body || !PR.$ || !PR.$(".pv-scroll")) return;
  const synth = window.speechSynthesis, KEY = "easyread-speak", S = PR.state;
  const st = Object.assign({ rate: 1, zh: "", en: "" }, PR.ls.get(KEY, null) || {});
  const save = () => PR.ls.set(KEY, st);
  let on = false, playing = false, list = [], i = 0, page = 0, bar = null, seq = 0, chars = null, block = null;
  const pdf = () => PR.pdfMain && PR.pdfMain();

  /* ---------- 聲音 ---------- */
  const voices = () => (synth ? synth.getVoices() : []);
  const langOf = (t) => ((t.match(new RegExp(CJK.source, "g")) || []).length > t.length * 0.12 ? "zh" : "en");
  const GOOD = /premium|enhanced|natural|siri|neural|優質|增強/i;
  const SILLY = /^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox|Junior|Ralph|Fred|Kathy|Eddy|Flo|Grandma|Grandpa|Reed|Rocko|Sandy|Shelley)/;
  function options(lang) {
    const want = lang === "zh" ? ((((S.paper || {}).meta || {}).target || "zh-TW") === "zh" ? ["zh-CN", "zh-TW", "zh-HK"] : ["zh-TW", "zh-CN", "zh-HK"]) : ["en-US", "en-GB", "en-AU", "en-IN"];
    const rank = (v) => { const k = want.indexOf(v.lang.replace("_", "-")); return (k < 0 ? 9 : k) * 10 + (GOOD.test(v.name) ? 0 : /Samantha|Meijia|Mei-Jia|美佳|Hanhan|Yating|Zira|Aria|Jenny|Daniel/i.test(v.name) ? 2 : SILLY.test(v.name) ? 8 : 4); };
    return voices().filter((v) => v.lang.toLowerCase().startsWith(lang)).sort((a, b) => rank(a) - rank(b));
  }
  PR.voiceFor = (lang) => voiceOf(lang);
  const nice = (lang) => { const o = options(lang), good = o.filter((v) => !SILLY.test(v.name)); return good.length ? good : o; };  // 選單裡不列那些搞怪的聲音（Bad News、Bubbles…）
  PR.voicesOf = nice;
  PR.setVoice = (lang, uri) => { st[lang] = uri; save(); };
  const voiceOf = (lang) => { const o = options(lang); return o.find((v) => v.voiceURI === st[lang]) || o[0] || null; };

  /* ---------- 亮哪一句 ---------- */
  function clear() { PR.$$(".pv-say").forEach((e) => e.remove()); if (window.CSS && CSS.highlights) { CSS.highlights.delete("say"); CSS.highlights.delete("say-w"); } }
  const uni = (idx) => {  // 字元編號 → 一行一個框
    const out = [];
    for (const k of idx) {
      if (k < 0 || !chars[k]) continue;
      const [, x0, y0, x1, y1] = chars[k], l = out[out.length - 1];
      if (l && y0 < l[3] - (y1 - y0) * 0.4 && y1 > l[1] + (y1 - y0) * 0.4 && x0 > l[0] - 0.01 && x0 < l[2] + 0.06) { l[2] = Math.max(l[2], x1); l[1] = Math.min(l[1], y0); l[3] = Math.max(l[3], y1); }
      else out.push([x0, y0, x1, y1]);
    }
    return out;
  };
  const pct = (v) => (v * 100).toFixed(3) + "%";
  function paintPdf(s, word) {
    const e = PR.pageNodes()[page - 1];
    if (!e) return;
    let box = e.node.querySelector(".pv-say");
    if (!box) { clear(); box = PR.el("div", { class: "pv-say" }, '<div class="s"></div><i class="w"></i>'); e.node.append(box); }
    if (!word) box.firstElementChild.innerHTML = uni(s.map).map(([x0, y0, x1, y1]) => '<i style="left:' + pct(x0) + ";top:" + pct(y0) + ";width:" + pct(x1 - x0) + ";height:" + pct(y1 - y0) + '"></i>').join("");
    const w = box.lastElementChild, r = word && uni(s.map.slice(word[0], word[1]))[0];
    w.hidden = !r;
    if (r) Object.assign(w.style, { left: pct(r[0]), top: pct(r[1]), width: pct(r[2] - r[0]), height: pct(r[3] - r[1]) });
    if (!word) keepInView(() => { const f = box.querySelector(".s i"); return f && f.getBoundingClientRect(); });
  }
  function paintText(s, word) {
    if (!(window.CSS && CSS.highlights && window.Highlight)) return;
    const range = (a, b) => { const g = document.createRange(), x = s.nodes[a], y = s.nodes[b - 1]; if (!x || !y || !x[0].isConnected) return null; g.setStart(x[0], x[1]); g.setEnd(y[0], Math.min(y[0].length, y[1] + 1)); return g; };
    const g = word ? range(word[0], word[1]) : range(0, s.text.length);
    if (!g) return;
    CSS.highlights.set(word ? "say-w" : "say", new Highlight(g));
    if (!word) { CSS.highlights.delete("say-w"); keepInView(() => g.getBoundingClientRect()); }
  }
  function keepInView(rectOf) {
    const r = rectOf(), sc = pdf() ? PR.$(".pv-scroll") : null, A = sc ? sc.getBoundingClientRect() : { top: 60, height: innerHeight - 60 };
    if (!r) return;
    const y = r.top - A.top;
    if (y > A.height * 0.2 && r.bottom - A.top < A.height * 0.72) return;
    (sc || window).scrollBy({ top: y - A.height * 0.3, behavior: "smooth" });
  }
  const paint = (word) => { const s = list[i]; if (!s) return; s.nodes ? paintText(s, word) : paintPdf(s, word); };

  /* ---------- 一頁／一段的句子 ---------- */
  async function loadPage(n) {
    const d = await PR.pageLines(n);
    chars = d.chars; page = n;
    return PR.speechSentences(d.lines, d.chars);
  }
  function loadBlock(b) {  // 文章的一段：文字節點一個字一個字記位置，公式唸成「公式」
    const text = [], nodes = [], w = document.createTreeWalker(b, NodeFilter.SHOW_TEXT, { acceptNode: (x) => (x.parentElement.closest(".katex, sup.cite, .acts, button, .mcount, [hidden], .en-peek") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    for (let x; (x = w.nextNode());) for (let k = 0; k < x.length; k++) { text.push(x.data[k]); nodes.push([x, k]); }
    const lines = [{ items: text.map((_, k) => k), x0: 0, y0: 0, x1: 1, y1: 1 }];
    return PR.speechSentences(lines, text.map((c) => [c.replace(/\s/, " "), 0, 0, 1, 1])).map((s) => ({ text: s.text, map: s.map, nodes: s.map.map((k) => nodes[k]) }));
  }
  const blocks = () => PR.$$("#paper > .blk, #paper > .paper-head").filter((b) => !/math|table|figure|references/.test(b.dataset.type || b.className));
  async function more(d) {  // 這一批唸完：下一頁／下一段
    if (list.length && !list[0].nodes) {
      for (let n = page + d; PR.pageNodes()[n - 1]; n += d) { const l = await loadPage(n); if (l.length) return l; }
      return null;
    }
    const bs = blocks();
    for (let k = bs.indexOf(block) + d; bs[k]; k += d) { const l = loadBlock(bs[k]); if (l.length) { block = bs[k]; if (PR.unseen) PR.unseen(bs[k]); return l; } }
    return null;
  }

  /* ---------- 播放 ---------- */
  function say() {
    const s = list[i], my = ++seq;
    if (!s || !on) return;
    synth.cancel();
    paint(); draw();
    if (!playing) return;
    const lang = langOf(s.text), v = voiceOf(lang), u = new SpeechSynthesisUtterance(s.text);
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = lang === "zh" ? "zh-TW" : "en-US";
    u.rate = Math.max(0.5, Math.min(3, st.rate));
    u.onboundary = (e) => { if (my === seq && (!e.name || e.name === "word")) paint(PR.wordAt(s.text, e.charIndex, e.charLength)); };
    u.onend = () => { if (my === seq && playing) next(1); };
    u.onerror = (e) => { if (my === seq && playing && !/interrupted|canceled/.test(e.error || "")) { playing = false; draw(); PR.toast(PR.t("無法使用此語音")); } };
    synth.speak(u);
  }
  async function next(d) {
    const k = i + d;
    if (k >= 0 && k < list.length) { i = k; return say(); }
    const my = ++seq, l = await more(d);
    if (my !== seq || !on) return;
    if (!l) { if (d > 0) PR.stopSpeak(); return; }
    clear(); list = l; i = d > 0 ? 0 : l.length - 1;
    say();
  }
  PR.speaking = () => on;
  PR.toggleSpeak = async function () {
    if (!synth) return PR.toast(PR.t("這台電腦沒有可用的語音"));
    if (on) { playing = !playing; if (playing) say(); else { seq++; synth.cancel(); draw(); } return; }
    let from = null;
    const sel = pdf() && PR.pdfSelection ? PR.pdfSelection() : null;
    if (pdf()) { list = await loadPage(sel ? sel.page : PR.pdfPage()); if (sel) from = list.findIndex((s) => s.map.includes(sel.range[0])); else {
      const e = PR.pageNodes()[page - 1], r = e && e.node.getBoundingClientRect(), top = r ? (PR.$(".pv-scroll").getBoundingClientRect().top + 60 - r.top) / r.height : 0;
      from = list.findIndex((s) => { const c = chars[s.map.find((k) => k >= 0)]; return c && c[2] >= top; });  // 從畫面上看得到的第一句開始
    } }
    else { const id = (PR.currentBlock && PR.currentBlock()) || PR.readingBlock(), bs = blocks(); block = bs.find((b) => b.dataset.id === id) || bs.find((b) => b.getBoundingClientRect().bottom > 80) || bs[0]; list = block ? loadBlock(block) : []; if (!list.length && block) list = (await more(1)) || []; }
    if (!list.length) { if (pdf()) { const l = await more(1); if (!l) return PR.toast(PR.t("本頁沒有可朗讀的文字")); list = l; } else return PR.toast(PR.t("本頁沒有可朗讀的文字")); }
    i = Math.max(0, from || 0); on = playing = true;
    getSelection().removeAllRanges();
    document.body.classList.add("speaking");
    say(); PR.emit("tools");
  };
  PR.stopSpeak = function () {
    if (!on) return;
    on = playing = false; seq++;
    synth.cancel(); clear();
    document.body.classList.remove("speaking");
    draw(); PR.emit("tools");
  };
  window.addEventListener("pagehide", () => synth && on && synth.cancel());

  /* ---------- 小播放器 ---------- */
  function draw() {
    if (!on) { if (bar) { const b = bar; bar = null; b.classList.remove("open"); setTimeout(() => b.remove(), 260); } return; }
    if (!bar) { bar = PR.el("div", { class: "say-bar", role: "toolbar", "aria-label": PR.t("朗讀") }); (pdf() ? PR.$("#pageview") : document.body).append(bar); requestAnimationFrame(() => bar && bar.classList.add("open")); }
    const b = (k, icon, title) => '<button data-say="' + k + '" title="' + PR.esc(title) + '">' + PR.icon(icon, "sm") + "</button>", s = list[i];
    bar.innerHTML = '<span class="say-w' + (playing ? " on" : "") + '"><i></i><i></i><i></i><i></i></span><span class="say-t">' + PR.esc(s ? s.text : "") + "</span>" +
      b("prev", "sback", PR.t("上一句（←）")) + '<button data-say="play" class="go" title="' + PR.esc((playing ? PR.t("暫停") : PR.t("繼續")) + "（R）") + '">' + PR.icon(playing ? "pause" : "play", "sm") + "</button>" + b("next", "sfwd", PR.t("下一句（→）")) +  // i18n-ok 標點
      '<button data-say="rate" class="say-r" title="' + PR.esc(PR.t("朗讀速度")) + '">' + st.rate + "×</button>" + b("voice", "speak", PR.t("語音")) + b("stop", "x", PR.t("關閉（Esc）"));
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("[data-say]");
    if (!b) return;
    e.stopPropagation();
    const k = b.dataset.say;
    if (k === "play") return PR.toggleSpeak();
    if (k === "stop") return PR.stopSpeak();
    if (k === "prev" || k === "next") return next(k === "next" ? 1 : -1);
    if (k === "rate") return PR.menu(b, [0.75, 1, 1.15, 1.3, 1.5, 1.75, 2].map((r) => ({ label: r + "×", checked: st.rate === r, fn: () => { st.rate = r; save(); say(); } })));
    if (k === "voice") {
      const s = list[i], lang = langOf(s ? s.text : ""), now = voiceOf(lang), opts = nice(lang).filter((v, n) => n < 14 || v === now);
      return PR.menu(b, [{ head: lang === "zh" ? PR.t("中文的聲音") : PR.t("英文的聲音") }].concat(opts.length ? opts.map((v) => ({ label: v.name.replace(/\s*\(.*?\)\s*$/, "") + (GOOD.test(v.name) ? " ✦" : ""), checked: v === now, fn: () => { st[lang] = v.voiceURI; save(); say(); } })) : [{ label: PR.t("系統裡沒有這個語言的聲音"), disabled: true }]));
    }
  }, true);
  document.addEventListener("keydown", (e) => {
    if (!on || e.metaKey || e.ctrlKey || e.altKey || (e.target.closest && e.target.closest("textarea, input, [contenteditable]"))) return;
    if (e.key === "Escape") PR.stopSpeak();
    else if (e.key === "ArrowRight" || e.key === "ArrowLeft") next(e.key === "ArrowRight" ? 1 : -1);
    else if (e.key === " ") PR.toggleSpeak();
    else return;
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);
  if (synth && synth.addEventListener) synth.addEventListener("voiceschanged", () => {});  // 有些系統要先問一次，聲音才會載進來
  if (synth) synth.getVoices();
})(typeof window !== "undefined" && window.PR ? window.PR : globalThis.PR);
