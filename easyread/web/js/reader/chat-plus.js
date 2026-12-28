/* 問 AI 的進階用法（chat.js 畫面板，這裡加功能）：
   - 指令（打 /，或輸入框左下的閃電）：常用的問法一按就問，推導、圖解、考我有專門的寫法；自己的問法也可以存成指令（{選取}、{頁碼} 會換成當下的）。
   - 改問題重問：問過的那句按鉛筆改掉再送，後面的對話另存一份，不會不見。
   - 換個模型再答一次、兩個模型一起答：同一題兩個回答，切換看或並排看，選一個當正式的（之後追問接著它）。
   - 接著問：回答底下三顆，模型順手給的，不用多花一次。
   - 唸出來、做成複習卡、整串存成筆記。 */
(function (PR) {
  "use strict";
  /* 打了什麼要列哪些指令：開頭是 / 而且還沒換行；空格之後的字照找 */
  PR.slashQuery = (v) => { const m = /^\/([^\n/]{0,24})$/.exec(v || ""); return m ? m[1].trim().toLowerCase() : null; };
  PR.slashFill = (text, sel, page) => String(text || "").replace(/\{(?:選取|选取|selection)\}/g, sel || "").replace(/\{(?:頁碼|页码|page)\}/g, page || "");
  if (typeof document === "undefined" || !document.body || !PR.chatCore) return;
  const st = PR.chatState(), core = PR.chatCore, S = PR.state, KEY = "easyread-chat-prompts";
  const panel = () => PR.$("#chatpanel");
  const CMDS = [
    ["explain", "bulb", PR.t("講到我懂"), PR.t("把這裡從頭講到我懂。"), "explain"], ["one", "l-quote", PR.t("一句話"), PR.t("用一句話講這裡在說什麼，再用一句話講為什麼重要。")],
    ["eg", "l-flask-conical", PR.t("舉例子"), PR.t("舉一個有數字的小例子，從頭算給我看。")], ["derive", "formula", PR.t("推導"), PR.t("把這裡的式子一步一步推給我看。"), "derive"],
    ["diagram", "l-workflow", PR.t("畫成圖"), PR.t("把這裡畫成圖讓我看懂。"), "diagram"], ["solve", "l-target", PR.t("解題"), PR.t("把這一題完整解給我看。"), "solve"],
    ["quiz", "l-brain", PR.t("考考我"), PR.t("考考我：一題一題問我，答完幫我批改"), "quiz"], ["exam", "l-graduation-cap", PR.t("猜考題"), PR.t("如果要考這份，最可能考哪五題？每題附答案要點和頁碼。")],
    ["compare", "compare", PR.t("比較"), PR.t("這裡的方法和前面講過的差在哪、各自什麼時候用？列成一張表。")], ["doubt", "alertc", PR.t("挑毛病"), PR.t("這裡的說法有什麼沒講的前提、站不住腳或容易被問倒的地方？")],
    ["code", "l-code", PR.t("寫程式"), PR.t("用最短的 Python 把這裡的方法寫出來，加上註解，附一筆可以跑的小資料。")], ["trans", "langs", PR.t("翻譯"), PR.t("翻成順的中文，術語第一次出現附原文。")],
    ["overview", "book", PR.t("整份導讀"), PR.t("整份在講什麼？每個部分的主題、要懂的觀念、需要的先備知識和數學。"), "overview"],
  ];
  const mine = () => { const p = PR.ls.get(KEY, null); return Array.isArray(p) ? p : []; };
  function saveMine(list) { PR.ls.set(KEY, list); PR.savePrefs("ui", { chat_prompts: list }); }
  if (PR.store.mode === "server") PR.api("/api/prefs").then((p) => { const l = ((p || {}).ui || {}).chat_prompts; if (Array.isArray(l)) PR.ls.set(KEY, l); }, () => {});
  const all = () => mine().map((x, i) => ["mine" + i, "star", x.name, x.text, null, i]).concat(CMDS);

  /* ---------- 指令 ---------- */
  let list = [], at = 0;
  function slash(ta, force) {
    const box = panel() && panel().querySelector(".ch-slash");
    if (!box) return;
    const q = force ? "" : PR.slashQuery(ta.value);
    if (q == null) { box.hidden = true; list = []; return; }
    list = all().filter(([id, , name, text]) => !q || (id + " " + name + " " + text).toLowerCase().includes(q));
    at = 0;
    box.hidden = false;
    box.innerHTML = '<div class="sl-list">' + (list.map(([id, icon, name, text, , own], i) => '<button data-sl="' + i + '" class="' + (i ? "" : "at") + '">' + PR.icon(icon, "sm") + "<b>" + PR.esc(name) + "</b><span>" + PR.esc(text) + "</span>" + (own != null ? '<i data-sl-edit="' + own + '" title="' + PR.t("改") + '">' + PR.icon("edit", "sm") + "</i>" : "") + "</button>").join("") || '<p class="hint">' + PR.t("沒有這個指令") + "</p>") +
      '</div><button class="sl-new" data-sl-new>' + PR.icon("plus", "sm") + PR.t("把常問的存成自己的指令") + "</button>";
  }
  function pick(i) {
    const c = list[i], ta = PR.$("#chatInput");
    if (!c || !ta) return;
    hide();
    const sel = st.sel || st.refs[0] || {}, page = (st.auto || {}).page || (PR.pdfPage ? PR.pdfPage() : ""), text = PR.slashFill(c[3], sel.quote, page);
    ta.value = "";
    if (st.streaming) { ta.value = text; return PR.autosize(ta); }
    core.send(text, null, null, c[4] ? { mode: c[4] } : null);
  }
  function hide() { const b = panel() && panel().querySelector(".ch-slash"); if (b) b.hidden = true; list = []; }
  function slashKey(e) {
    const box = panel() && panel().querySelector(".ch-slash");
    if (!box || box.hidden || e.isComposing) return false;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { at = (at + (e.key === "ArrowDown" ? 1 : list.length - 1)) % Math.max(1, list.length); PR.$$("[data-sl]", box).forEach((b, i) => { b.classList.toggle("at", i === at); if (i === at) b.scrollIntoView({ block: "nearest" }); }); }
    else if (e.key === "Enter" || e.key === "Tab") { if (!list.length) return false; pick(at); }
    else if (e.key === "Escape") hide();
    else return false;
    e.preventDefault(); e.stopPropagation();
    return true;
  }
  async function editMine(i) {
    const l = mine(), old = l[i] || { name: "", text: (PR.$("#chatInput") || {}).value.replace(/^\/.*/, "") || "" };
    const dlg = PR.$("#readerDlg"), box = dlg.querySelector(".dialog");
    box.innerHTML = "<h2>" + (l[i] ? PR.t("改指令") : PR.t("新的指令")) + '</h2><label class="sl-f"><span>' + PR.t("名字") + '</span><input type="text" data-sf="name" maxlength="16" placeholder="' + PR.t("例如：教授會問什麼") + '" value="' + PR.esc(old.name) + '"></label><label class="sl-f"><span>' + PR.t("要問什麼") + '</span><textarea data-sf="text" rows="5" placeholder="' + PR.esc(PR.t("可以放 {選取}、{頁碼}，問的時候換成當下的")) + '">' + PR.esc(old.text) + '</textarea></label><div class="actions">' + (l[i] ? '<button class="btn danger" data-sf-del>' + PR.t("刪掉") + '</button><span class="grow"></span>' : "") + '<button class="btn" data-sf-x>' + PR.t("取消") + '</button><button class="btn primary" data-sf-ok>' + PR.t("存起來") + "</button></div>";
    dlg.classList.add("open");
    box.querySelector('[data-sf="name"]').focus();
    box.onclick = (e) => {
      if (e.target.closest("[data-sf-x]")) return dlg.classList.remove("open");
      const del = e.target.closest("[data-sf-del]");
      if (!del && !e.target.closest("[data-sf-ok]")) return;
      const name = box.querySelector('[data-sf="name"]').value.trim(), text = box.querySelector('[data-sf="text"]').value.trim();
      if (!del && (!name || !text)) return;
      if (del) l.splice(i, 1); else if (l[i]) l[i] = { name, text }; else l.unshift({ name, text });
      saveMine(l.slice(0, 40)); dlg.classList.remove("open"); box.onclick = null;
      PR.toast(del ? PR.t("刪掉了") : PR.t("存好了，打 / 就看得到"), null, 1800);
    };
  }

  /* ---------- 同一題的另一個回答 ---------- */
  const view = {};       // 回答 id → 正在看第幾個（0 是正式的那個；"side" 並排）
  const running = {};    // 回答物件 → {model, content, ctrl, error}（正在寫的那個）
  const runs = new Map();
  const wide = () => (panel() || {}).clientWidth > 640;
  const altsOf = (m) => (m.alts || []).concat(runs.has(m) ? [runs.get(m)] : []);
  function tabs(m) {
    const a = altsOf(m);
    if (!a.length) return "";
    const v = view[m.id || "live"] == null ? (wide() ? "side" : 0) : view[m.id || "live"];
    return '<div class="cm-alts seg">' + [m].concat(a).map((x, i) => '<button data-c="alt-view" data-v="' + i + '" class="' + (v === i ? "on" : "") + '">' + PR.esc(x.model || "AI") + (x.ctrl ? '<span class="spin"></span>' : "") + "</button>").join("") + '<button data-c="alt-view" data-v="side" class="' + (v === "side" ? "on" : "") + '" title="' + PR.t("並排看") + '">' + PR.icon("cols2", "sm") + "</button></div>";
  }
  const altHtml = (x, i, m) => '<div class="alt" data-alt="' + i + '">' + (x.error ? '<p class="err">' + PR.esc(x.error) + "</p>" : x.content ? PR.mdBlocks(x.content, x.ctrl ? { live: true } : null) : '<p class="thinking"><i class="orb busy"></i></p>') +
    (!x.ctrl && m.id ? '<div class="alt-do"><button data-c="alt-use" data-v="' + (i - 1) + '" title="' + PR.t("之後追問接著這個回答") + '">' + PR.icon("check", "sm") + PR.t("用這個") + '</button><button data-c="alt-copy" data-v="' + (i - 1) + '" title="' + PR.t("复制") + '">' + PR.icon("copy", "sm") + '</button><button data-c="alt-drop" data-v="' + (i - 1) + '" title="' + PR.t("拿掉") + '">' + PR.icon("x", "sm") + "</button></div>" : "") + "</div>";
  function body(m) {
    const a = altsOf(m);
    if (!a.length) return "";
    const v = view[m.id || "live"] == null ? (wide() ? "side" : 0) : view[m.id || "live"];
    if (v === "side") return '<div class="alt-side"><div class="alt main"><h5>' + PR.esc(m.model || "AI") + "</h5>" + PR.mdBlocks(m.content) + "</div>" + a.map((x, i) => '<div class="alt-col"><h5>' + PR.esc(x.model || "AI") + "</h5>" + altHtml(x, i + 1, m) + "</div>").join("") + "</div>";
    return v ? altHtml(a[v - 1] || a[0], v, m) : "";
  }
  const paintAlt = PR.throttle(() => {
    for (const [m, x] of runs) {
      const node = panel() && Array.from(panel().querySelectorAll(".cm.ai")).find((e) => (m.id ? e.dataset.id === m.id : !e.nextElementSibling)), el = node && node.querySelector('.alt[data-alt="' + ((m.alts || []).length + 1) + '"]');
      if (el) el.innerHTML = x.content ? PR.mdBlocks(x.content.replace(/\n*@@[\s\S]*$/, ""), { live: true }) : '<p class="thinking"><i class="orb busy"></i></p>';
    }
  }, 90);
  /* 再答一次：t 對話、i 問題是第幾則、m 原本的回答、model 用哪個模型 */
  async function again(t, user, m, model, upto) {
    if (runs.has(m)) return;
    const x = { model: core.modelOf(model).label, content: "", ctrl: new AbortController() };
    runs.set(m, x);
    if (m.id) view[m.id] = wide() ? "side" : (m.alts || []).length + 1;
    PR.chatRender();
    let usage = null;
    try {
      const r = await fetch("/api/p/" + PR.pid + "/chat", { method: "POST", signal: x.ctrl.signal, headers: { "Content-Type": "application/json", "X-Token": PR.token || "" },
        body: JSON.stringify(Object.assign({ alt: true, upto, thread: t.local ? null : t.id, text: user.content, anchor: user.anchor, page: user.page, quote: user.quote, refs: user.refs || [], images: user.images, model, answer_style: user.answer_style, mode: user.mode, scope: user.scope || null }, PR.web.body(core.modelOf(model)))) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "HTTP " + r.status);
      const rd = r.body.getReader(), dec = new TextDecoder();
      for (let buf = "";;) {
        const { value, done } = await rd.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        for (let i; (i = buf.indexOf("\n")) >= 0;) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (!line.trim()) continue; const ev = JSON.parse(line); if (ev.model) x.model = ev.model; if (ev.t) { x.content += ev.t; paintAlt(); } if (ev.done) { if (typeof ev.text === "string") x.content = ev.text; usage = ev.usage; } if (ev.error) x.error = ev.error; }
      }
    } catch (e) { if (e.name !== "AbortError") x.error = PR.t("没能回答：{msg}", { msg: e.message }); }
    delete x.ctrl;
    for (let k = 0; k < 600 && !m.id && !m.error; k++) await new Promise((r) => setTimeout(r, 250));  // 兩個一起答：等正式的那個存好才有 id 可以掛
    runs.delete(m);
    if (x.error) { PR.toast(PR.esc(x.error)); } else if (x.content && m.id && !t.local) {
      (m.alts = m.alts || []).push({ model: x.model, content: x.content });
      if (view.live != null) { view[m.id] = view.live; delete view.live; }
      PR.api("/api/p/" + PR.pid + "/chat/alt", { method: "POST", body: { thread: t.id, id: m.id, alt: { model: x.model, content: x.content, usage } } }).catch((e) => PR.toast(PR.esc(e.message)));
    }
    if (!st.streaming) PR.chatRender();
  }
  function modelMenu(at0, fn, head) { PR.menu(at0, [{ head }].concat(st.models.map((x) => ({ label: x.label, count: x.source || "", disabled: x.ready === false, fn: () => fn(x.id) })))); }

  PR.chatPlus = {
    slash, slashKey,
    userActs: (m, i) => '<button class="cm-edit" data-c="edit" data-i="' + i + '" title="' + PR.t("改這個問題，重問一次") + '">' + PR.icon("edit", "sm") + "</button>",
    acts: () => '<button data-c="alt" title="' + PR.t("換一個模型再答一次，兩個回答對照著看") + '">' + PR.icon("compare", "sm") + '</button><button data-c="say" title="' + PR.t("唸出來") + '">' + PR.icon("speak", "sm") + "</button>" + (PR.cardsFromNote ? '<button data-c="cards" title="' + PR.t("做成複習卡") + '">' + PR.icon("l-brain", "sm") + "</button>" : ""),
    nexts(m, i) { const t = core.thread(), last = t && t.messages[t.messages.length - 1] === m; return last && (m.next || []).length ? '<div class="cm-next">' + m.next.map((q) => '<button data-c="next-q">' + PR.icon("l-message-circle", "sm") + "<span>" + PR.esc(q) + "</span></button>").join("") + "</div>" : ""; },
    tabs, body,
    also(t, user, m, model) { if (model && model !== st.model) again(t, user, m, model, t.messages.length - 2); },
    alsoRow: (s) => '<hr><div class="ch-also"><span>' + PR.icon("compare", "sm") + PR.t("再加一個一起答") + '</span><button data-c="also" class="' + (s.also ? "on" : "") + '">' + (s.also ? PR.esc(core.modelOf(s.also).label) : PR.t("不加")) + PR.icon("chevron", "sm") + "</button></div>",
    act(c, b) {
      const card = b.closest(".cm.ai"), t = core.thread(), m = card && t && t.messages.find((x) => x.id === card.dataset.id), i = m ? t.messages.indexOf(m) : -1, v = b.dataset.v;
      if (c === "slash") { const ta = PR.$("#chatInput"), box = panel().querySelector(".ch-slash"); if (!box.hidden) hide(); else { slash(ta, true); ta.focus(); } return true; }
      if (c === "also") { modelMenu(b, (id) => { st.also = id === st.model ? "" : id; PR.chatRender(); }, PR.t("和 {m} 一起答的", { m: core.modelOf(st.model).label })); if (st.also) { const menu = PR.$("#ctxmenu .menu-list"); menu.insertAdjacentHTML("beforeend", '<hr><button class="mi" data-also-off><span>' + PR.t("不加") + "</span></button>"); menu.querySelector("[data-also-off]").onclick = (e) => { e.stopPropagation(); st.also = ""; PR.closeMenu(); PR.chatRender(); }; } return true; }
      if (c === "next-q") { if (!st.streaming) core.send(b.textContent.trim()); return true; }
      if (c === "edit") { editQ(+b.dataset.i, b.closest(".cm.user")); return true; }
      if (c === "chat-more") {
        PR.menu(b, [{ label: PR.t("整串存成一份筆記"), icon: "notes", fn: toNote }, { label: PR.t("複製整串"), icon: "copy", fn: () => navigator.clipboard.writeText(md(t)).then(() => PR.toast(PR.t("已复制"), null, 1200)) }, { label: PR.t("我的指令…"), icon: "l-zap", fn: () => { const ta = PR.$("#chatInput"); ta.focus(); slash(ta, true); } }]);
        return true;
      }
      if (!m) return false;
      if (c === "alt") { modelMenu(b, (id) => again(t, t.messages[i - 1], m, id, i - 1), PR.t("用哪個模型再答一次")); return true; }
      if (c === "alt-view") { view[m.id] = v === "side" ? "side" : +v; PR.chatRender(); keep(m.id); return true; }
      if (c === "alt-copy") { navigator.clipboard.writeText(m.alts[+v].content).then(() => PR.toast(PR.t("已复制"), null, 1200)); return true; }
      if (c === "alt-use" || c === "alt-drop") {
        const k = +v;
        PR.api("/api/p/" + PR.pid + "/chat/alt", { method: "POST", body: { thread: t.id, id: m.id, [c === "alt-use" ? "use" : "drop"]: k } }).then((d) => { st.threads = d.threads || st.threads; view[m.id] = 0; PR.chatRender(); keep(m.id); }, (e) => PR.toast(PR.esc(e.message)));
        return true;
      }
      if (c === "say") { say(m, b); return true; }
      if (c === "cards") { const q = t.messages[i - 1] || {}; PR.cardsFromNote({ id: "", body: (q.content ? "**" + q.content + "**\n\n" : "") + m.content, page: q.page || 0, quote: q.quote || "" }); return true; }
      return false;
    },
  };
  const keep = (id) => { const e = panel().querySelector('.cm.ai[data-id="' + CSS.escape(id) + '"]'); if (e) e.scrollIntoView({ block: "nearest" }); };
  panel().addEventListener("click", (e) => {
    const n = e.target.closest("[data-sl-new]"), ed = e.target.closest("[data-sl-edit]"), s = e.target.closest("[data-sl]");
    if (!n && !ed && !s) return;
    e.stopPropagation();
    if (n || ed) { hide(); return editMine(ed ? +ed.dataset.slEdit : -1); }
    pick(+s.dataset.sl);
  }, true);

  /* ---------- 改問題重問 ---------- */
  function editQ(i, el) {
    const t = core.thread(), u = t && t.messages[i];
    if (!u || st.streaming) return;
    el.classList.add("editing");
    el.querySelector(".bubble").innerHTML = '<textarea rows="1"></textarea><div class="ed-do"><button class="btn sm" data-ed="x">' + PR.t("取消") + '</button><button class="btn sm accent" data-ed="ok">' + PR.icon("arrowUp", "sm") + PR.t("重問") + "</button></div>";
    const ta = el.querySelector("textarea");
    ta.value = u.content; PR.autosize(ta); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
    const go = async () => {
      const text = ta.value.trim();
      if (!text) return;
      try { if (!t.local) { const d = await PR.api("/api/p/" + PR.pid + "/chat/cut", { method: "POST", body: { thread: t.id, index: i } }); st.threads = d.threads || st.threads; st.cur = t.id; } else t.messages.length = i; }
      catch (e) { return PR.toast(PR.esc(e.message)); }
      const keepRefs = st.refs, keepSel = st.sel;
      core.send(text, null, u.refs && u.refs.length ? u.refs : u.anchor || u.page ? [{ anchor: u.anchor || "", quote: u.quote || "", page: u.page }] : [], u.mode ? { mode: u.mode } : null);
      st.refs = keepRefs; st.sel = keepSel;
    };
    ta.addEventListener("input", () => PR.autosize(ta));
    ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); go(); } if (e.key === "Escape") { e.stopPropagation(); PR.chatRender(); } });
    el.addEventListener("click", (e) => { const b = e.target.closest("[data-ed]"); if (b) { e.stopPropagation(); b.dataset.ed === "ok" ? go() : PR.chatRender(); } });
  }

  /* ---------- 唸、存 ---------- */
  let talking = null;
  function say(m, b) {
    const synth = window.speechSynthesis;
    if (!synth) return;
    if (PR.stopSpeak) PR.stopSpeak();
    synth.cancel();
    if (talking === m) { talking = null; b.classList.remove("on"); return; }
    PR.$$('[data-c="say"].on', panel()).forEach((x) => x.classList.remove("on"));
    talking = m; b.classList.add("on");
    const text = PR.plain(m.content.replace(/```[\s\S]*?```/g, "").replace(/\$\$[\s\S]*?\$\$/g, PR.t("（公式）"))), parts = text.split(/(?<=[。！？.!?])\s*|\n+/).filter((x) => /[\p{L}\p{N}]/u.test(x)), rate = (PR.ls.get("easyread-speak", null) || {}).rate || 1;
    parts.forEach((p, k) => { const u = new SpeechSynthesisUtterance(p), zh = /[㐀-鿿]/.test(p), v = PR.voiceFor && PR.voiceFor(zh ? "zh" : "en"); if (v) { u.voice = v; u.lang = v.lang; } else u.lang = zh ? "zh-TW" : "en-US"; u.rate = rate; if (k === parts.length - 1) u.onend = () => { if (talking === m) { talking = null; b.classList.remove("on"); } }; synth.speak(u); });
  }
  const md = (t) => (t.messages || []).map((m) => (m.role === "user" ? "### " + m.content.replace(/\n+/g, " ") + (m.page ? " [p." + m.page + "](/read/" + PR.pid + "#page=" + m.page + ")" : "") : m.content.replace(/^(#{1,4}) /gm, "#$1 "))).join("\n\n");
  async function toNote() {
    const t = core.thread(), p = (S.paper || {}).meta || {};
    try { const n = await PR.api("/api/notes", { method: "POST", body: { title: PR.plain(t.title || PR.t("问 AI")) + " · " + (p.short_zh || p.title_zh || p.title_en || ""), body: md(t), papers: [PR.pid] } }); if (PR.notesChanged) PR.notesChanged(); PR.toast(PR.t("已存成獨立筆記"), { label: PR.t("打開"), fn: () => PR.navigate("/note/" + n.id) }, 7000); }
    catch (e) { PR.toast(PR.t("沒建成：{msg}", { msg: PR.esc(e.message) })); }
  }

  /* ---------- 畫線顏色的意思 ---------- */
})(typeof window !== "undefined" && window.PR ? window.PR : globalThis.PR);
