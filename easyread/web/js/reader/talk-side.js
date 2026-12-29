/* 講稿的右邊（talk.js 的 PR.tlk）：
   - 討論：只談怎麼講這一篇。回答裡要改講稿的地方是一張卡，看得到換掉哪一句、換成什麼，按一下套用（可以復原）；教的說法是一列一列，可以聽、插入、加字卡。
   - 常用說法：英文 137 句（依用途分類，附中文和使用時機）、中文的承接說法；點「插入」就放進講稿現在這一句後面。
   - 發音：這份講稿裡容易唸錯的詞（AI 列的＋常唸錯的詞表裡有出現的），聽、慢速聽、加字卡、跳到用到的那一句。
   - 論文頁面：講到哪一頁就是哪一頁，圖的位置框起來。
   - 校對結果：改了哪幾句、為什麼，可以改回去。
   選起來的字：朗讀、查單字、加字卡、拿去討論。 */
(function (PR) {
  "use strict";
  const K = PR.tlk, { t, esc, ic, url } = K, P = PR.pid;
  let live = null, cat = "", find = "", pg = 0, rect = null, box = null;
  const S = () => K.S, cur = () => K.cur();
  const icon = (i) => PR.icon(i), btn = (k, i, l, x) => '<button type="button" data-sd="' + k + '" title="' + esc(l) + '" aria-label="' + esc(l) + '"' + (x || "") + ">" + ic(i) + "</button>";
  const TABS = () => [["chat", "chats", t("討論")], ["say", "l-quote", t("常用說法")]].concat(K.en() ? [["sound", "volume", t("發音")]] : [], [["page", "page", t("論文頁面")]], cur() && ((cur().fixes || []).length || cur().checked) ? [["fix", "check2", t("校對結果")]] : []);

  /* 換分頁才整個重畫。已經在討論：只換上面的訊息，輸入框（打到一半的字、注音選字中）完全不動；離開討論時記著捲到哪裡 */
  function draw(b) {
    box = b; const tabs = TABS(); let s = S().side; if (!tabs.some((x) => x[0] === s)) s = S().side = "chat"; K.keep({ tab: s });
    if (!b.querySelector(".tlk-sb")) b.innerHTML = '<nav class="tlk-tabs"></nav><div class="tlk-sb"></div>';
    const n = b.lastChild, was = n.dataset.s, ms = n.querySelector(".tlk-ms"); K.put(b.firstChild, tabs.map(([k, i, l]) => '<button type="button" data-st="' + k + '" class="' + (k === s ? "on" : "") + '" title="' + l + '" aria-label="' + l + '">' + icon(i) + "</button>").join(""));
    if (ms) S().chatAt = ms.scrollHeight - ms.scrollTop - ms.clientHeight < 40 ? null : ms.scrollTop;
    if (was === s && s === "chat" && ms && n._doc === cur().id) return chatRows(n);
    n.dataset.s = s; n._doc = cur().id; ({ chat, say, sound, page: pageTab, fix }[s])(n);
  }
  const redraw = () => { if (box && box.isConnected && S().side) draw(box); };
  const fly = (n) => { const r = n.getBoundingClientRect(); return { left: r.left, top: r.top, width: Math.max(120, Math.min(240, r.width)), height: Math.max(56, Math.min(130, r.height)) }; };

  /* ---------- 討論 ---------- */
  const where = () => { const p = S().at && PR.talkFind(cur().parts, S().at); return p ? [p[0] + 1, p[1] + 1] : null; };
  /* 這張卡現在的狀態：done 已經在講稿裡了、go 可以套用、空的是原本那一句不在了。看講稿的內容決定，復原、自己改掉之後也對 */
  const stateOf = (o) => {
    const was = o.at && K.find(o.at), have = (l) => K.lines(cur().parts).some((x) => PR.talkPlain(x.t) === PR.talkPlain(l.t));
    if (o.op === "delete") return was ? "go" : o.at ? "done" : ""; if (!o.lines.length) return "";
    if (o.op === "replace") return was ? (PR.talkPlain(was.t) === PR.talkPlain(o.lines[0].t) ? "done" : "go") : o.lines.every(have) ? "done" : "";
    return o.lines.every(have) ? "done" : was ? "go" : "";
  };
  const blocks = new WeakMap(), blocksOf = (m) => { const c = blocks.get(m); if (c && c.a === m.a && c.map === m.map) return c.b; const b = PR.talkBlocks(m.a || "", m.map); blocks.set(m, { a: m.a, map: m.map, b }); return b; };
  function opCard(o, key) {
    const was = o.at && K.find(o.at), st = o.open ? "" : stateOf(o), nth = (o.code || "").split("-");
    const head = { replace: t("修改第 {a} 段第 {b} 句", { a: nth[0], b: nth[1] }), after: t("加在第 {a} 段第 {b} 句之後", { a: nth[0], b: nth[1] }), before: t("加在第 {a} 段第 {b} 句之前", { a: nth[0], b: nth[1] }), delete: t("刪除第 {a} 段第 {b} 句", { a: nth[0], b: nth[1] }) }[o.op];
    return '<div class="tlk-op' + (o.open ? " open" : "") + (st === "done" ? " done" : "") + '" data-op="' + key + '"><header><button type="button" data-sd="goto" data-id="' + (o.at || "") + '">' + head + "</button>" + (o.open ? '<i class="orb busy"></i>' : st === "done" ? "<span>" + ic("check2") + t("已套用") + "</span>" : st ? '<button type="button" class="go" data-sd="apply">' + t("套用") + "</button>" : "") + "</header>" +
      ((o.op === "replace" || o.op === "delete") && was && st === "go" ? "<s>" + esc(PR.talkPlain(was.t)) + "</s>" : "") + o.lines.map((l) => "<p" + (K.en() ? ' lang="en"' : "") + ">" + (K.en() ? PR.talkMarks(l.t) : esc(l.t)) + "</p>" + (l.z ? "<small>" + esc(l.z) + "</small>" : "")).join("") + "</div>";
  }
  const sayRow = (r, k) => '<div class="tlk-s" data-phrase="' + esc(r[0]) + '" data-z="' + esc(r[1] || "") + '" data-w="' + esc(r[2] || "") + '"><div><b' + (/[A-Za-z]{2}/.test(r[0]) && !/[㐀-鿿]/.test(r[0]) ? ' lang="en"' : "") + ">" + esc(r[0]) + "</b>" + (r[1] ? "<span>" + esc(r[1]) + "</span>" : "") + (r[2] ? "<em>" + esc(r[2]) + "</em>" : "") + "</div><nav>" + btn("hear", "speak", t("朗讀")) + btn("put", "plus", t("插入講稿")) + btn("card", "cards", t("加入字卡")) + "</nav></div>";
  const allBtn = (m) => { const n = blocksOf(m).filter((b) => b.k === "op" && !b.open && stateOf(b) === "go").length; return n > 1 ? '<button type="button" class="btn line tlk-all" data-sd="applyall" data-m="' + m.id + '">' + ic("check2") + t("全部套用（{n}）", { n }) + "</button>" : ""; };
  const answer = (m, open) => blocksOf(m).map((b, i) => (b.k === "md" ? '<div class="md">' + PR.mdBlocks(b.t) + "</div>" : b.k === "op" ? opCard(b, m.id + "/" + i) : '<div class="tlk-sl">' + b.rows.map(sayRow).join("") + "</div>")).join("") + (open ? "" : '<div class="tlk-al">' + allBtn(m) + "</div>");
  function ops() {  // 講稿改了：卡片上的「套用／已套用」跟著換（只換卡片，不整個重畫）
    if (!box || !box.isConnected || !S() || S().side !== "chat") return;
    box.querySelectorAll(".tlk-m .tlk-op").forEach((n) => { const o = opOf(n.dataset.op); if (!o) return; const h = opCard(o, n.dataset.op); if (n.outerHTML === h) return; const d = document.createElement("div"); d.innerHTML = h; if (d.innerHTML !== n.outerHTML) n.replaceWith(d.firstChild); });
    box.querySelectorAll(".tlk-al").forEach((n) => { const m = (cur().chat || []).find((x) => x.id === n.closest(".tlk-m").dataset.m); if (m) K.put(n, allBtn(m)); });
  }
  const msg = (m, open) => '<article class="tlk-m" data-m="' + m.id + '"><p class="q">' + esc(m.q) + "</p>" + (m.a ? answer(m, open) : '<div class="tlk-dots"><i></i><i></i><i></i></div>') + (open ? "" : "<footer>" + btn("forget", "trash", t("刪除這則討論")) + (m.model ? "<em>" + esc(m.model) + "</em>" : "") + "</footer>") + "</article>";
  const ASK = {
    plain: "把這一句改得更白話，讓沒讀過論文的人聽一次就懂。",  // i18n-ok 給模型的問題
    example: "在這裡加進貫穿全篇的那個例子，一步一步說明。",  // i18n-ok 給模型的問題
    link: "把這一句改寫，讓它自然接上前一句。",  // i18n-ok 給模型的問題
    mean: "說明這一句的意思，以及論文的依據在哪一頁。",  // i18n-ok 給模型的問題
    easy: "把這一句換成更簡單、更好念的英文，意思不變。",  // i18n-ok 給模型的問題
    use: "教我三個適合用在這一句前後的英文說法。",  // i18n-ok 給模型的問題
    flow: "檢查整份講稿的順序和銜接，指出聽的人可能跟不上的地方，並提供修改。",  // i18n-ok 給模型的問題
    asked: "列出教授聽完最可能追問的三件事，以及講稿中可以先補上的說明。",  // i18n-ok 給模型的問題
    less: "如果時間少三分鐘，建議拿掉或縮短哪幾句，並提供修改。",  // i18n-ok 給模型的問題
    start: "檢查開場是否清楚說明論文做到什麼，並提供修改。",  // i18n-ok 給模型的問題
    join: "依照這份講稿，教我五個段落之間可以用的英文銜接說法。",  // i18n-ok 給模型的問題
    point: "依照這份講稿裡的圖表，教我指圖表時可以用的英文說法。",  // i18n-ok 給模型的問題
  };
  function chips() {
    const L = where() ? [["plain", t("更白話")], ["example", t("加入例子")], ["link", t("銜接前一句")], ["mean", t("說明意思")]].concat(K.en() ? [["easy", t("簡化英文")], ["use", t("可用的說法")]] : []) : [["flow", t("檢查脈絡")], ["asked", t("可能的提問")], ["less", t("縮短時間")], ["start", t("加強開場")]].concat(K.en() ? [["join", t("銜接用語")], ["point", t("圖表用語")]] : []);
    return L.map(([k, l]) => '<button type="button" data-sq="' + k + '">' + esc(l) + "</button>").join("");
  }
  function chat(b) {
    b.innerHTML = '<div class="tlk-ms"></div><div class="tlk-ask-b"><div class="tlk-qs"></div><form class="tlk-qf"><span class="tlk-at"></span><textarea rows="1" maxlength="4000" placeholder="' + t("詢問怎麼講解、怎麼修改") + '">' + esc(S().typed) + '</textarea><footer><button type="button" data-sd="model" title="' + t("更換模型") + '"></button><span class="grow"></span><button type="submit" class="go"></button></footer></form></div>';
    chatRows(b); if (S().typed) PR.autosize(b.querySelector("textarea"));
  }
  function chatRows(b) {
    const l = b.querySelector(".tlk-ms"), go = b.querySelector(".tlk-qf .go"); l.innerHTML = (cur().chat || []).map((m) => msg(m)).join("") + (live ? msg(live, true) : "");
    K.put(b.querySelector('[data-sd="model"]'), esc((PR.chatModel && PR.chatModel.label()) || "AI")); K.put(go, ic(live ? "stop" : "send")); go.title = live ? t("停止") : t("送出");
    l.scrollTop = S().chatAt == null ? l.scrollHeight : S().chatAt; at();
  }
  const at = () => {
    if (!box || !S()) return; const w = where(), Q = S().quote, n = box.querySelector(".tlk-at"), c = box.querySelector(".tlk-qs");
    if (n) K.put(n, Q || w ? "<b>" + (Q ? esc(Q.slice(0, 60)) + (Q.length > 60 ? "…" : "") : t("第 {a} 段第 {b} 句", { a: w[0], b: w[1] })) + "</b>" + btn("noat", "x", t("取消選取")) : "");
    if (c && !live) K.put(c, chips());
  };
  async function ask(text, quote) {
    if (live || !text.trim()) return;
    K.leave(); await K.flush();
    const s = S(), x = cur(), c = new AbortController(); live = { id: "live", q: text.trim(), a: "", map: {}, c }; s.jobs.ask = c; const qs = box && box.querySelector(".tlk-ms"); redraw(); if (qs) { s.chatAt = null; qs.scrollTop = qs.scrollHeight; }
    const paint = PR.throttle(() => { if (!live || !box || !box.isConnected || s.side !== "chat") return; const l = box.querySelector(".tlk-ms"), n = l && l.lastElementChild; if (!n) return; const low = l.scrollHeight - l.scrollTop - l.clientHeight < 90; n.outerHTML = msg(live, true); if (low) l.scrollTop = l.scrollHeight; }, 90);
    try {
      const row = await PR.aiJob(url + "/ask", { id: x.id, q: text.trim(), lines: s.at ? [s.at] : [], quote: quote || "", model: K.model() }, { signal: c.signal, on: (ev) => { if (!live) return; if (ev.map) live.map = ev.map; if (ev.t) { live.a += ev.t; paint(); } } });
      x.chat = (x.chat || []).concat(row);
    } catch (e) { if (e.name !== "AbortError") PR.toast(esc(e.message)); else if (live && live.a) x.chat = (x.chat || []).concat({ id: "tmp" + Date.now(), q: live.q, a: live.a, map: live.map }); }
    live = null; delete s.jobs.ask; if (S() === s && s.side === "chat") redraw();
  }
  const opOf = (key) => { const [mid, i] = key.split("/"), m = (cur().chat || []).find((x) => x.id === mid); return m && blocksOf(m)[+i]; };

  /* ---------- 常用說法 ---------- */
  const CAT = () => ({ open: t("開場"), problem: t("帶出問題"), back: t("回扣前面"), move: t("換到下一段"), figure: t("看圖表"), arch: t("架構與式子"), example: t("舉例"), contrast: t("比較"), reason: t("說明原因"), simple: t("簡化說明"), meaning: t("結果的意義"), hedge: t("保留語氣"), critique: t("評論"), sum: t("總結"), answer: t("回答提問"), time: t("爭取思考時間"), clarify: t("確認問題"), unsure: t("表示不確定"), repair: t("更正與不同意見"), types: t("各類論文") });
  function say(b) {
    const src = K.en() ? PR.TALK_EN : PR.TALK_ZH.map(([c, rows]) => [c, rows.map((r) => [r[0], "", r[1]])]), names = src.map((g) => g[0]), names2 = CAT(); if (cat && !names.includes(cat)) cat = "";
    b.innerHTML = '<label class="tlk-find">' + ic("search") + '<input type="text" placeholder="' + t("搜尋說法") + '" value="' + esc(find) + '"></label><div class="tlk-cats">' + names.map((c) => '<button type="button" data-cat="' + esc(c) + '" class="' + (c === cat ? "on" : "") + '">' + esc(names2[c]) + "</button>").join("") + '</div><div class="tlk-sl"></div>';
    list();
    function list() { const q = find.toLowerCase(); b.querySelector(".tlk-sl").innerHTML = src.filter((g) => (q ? true : !cat || g[0] === cat)).map(([c, rows]) => { const r = rows.filter((x) => !q || x.join(" ").toLowerCase().includes(q)); return r.length ? (cat && !q ? "" : "<h4>" + esc(names2[c]) + "</h4>") + r.map(sayRow).join("") : ""; }).join(""); }
    b.querySelector("input").addEventListener("input", (e) => { find = e.target.value.trim(); list(); });
  }

  /* ---------- 發音 ---------- */
  function words() {
    const x = cur(), text = x.parts.map((p) => p.lines.map((l) => PR.talkPlain(l.t)).join(" ")).join(" ").toLowerCase(), out = [], have = new Set();
    const put = (w) => { const k = w.w.toLowerCase(); if (!have.has(k)) { have.add(k); out.push(w); } };
    PR.TALK_WORDS.forEach(([w, ipa, s, z]) => { if (new RegExp("\\b" + w.toLowerCase() + "s?\\b").test(text)) put({ w, ipa, say: s, z }); });  // 查證過的詞表優先
    (x.words || []).forEach(put);
    return out.sort((a, b) => text.indexOf(a.w.toLowerCase()) - text.indexOf(b.w.toLowerCase()));
  }
  const beat = (s) => esc(s || "").replace(/\b([A-Z]{2,}[a-z]?|[A-Z](?=-))\b/g, "<b>$1</b>");
  function sound(b) {
    const ws = words();
    b.innerHTML = '<header class="tlk-sh"><b>' + t("{n} 個詞", { n: ws.length }) + '</b><span class="grow"></span>' + btn("cardall", "cards", t("全部加入字卡")) + "</header>" + ws.map((w, i) => '<div class="tlk-wd" data-i="' + i + '"><div><b lang="en">' + esc(w.w) + "</b><span>" + esc(w.ipa) + "</span><em>" + beat(w.say) + "</em><small>" + esc(w.z) + "</small></div><nav>" + btn("wsay", "speak", t("朗讀")) + btn("wslow", "gauge", t("慢速朗讀")) + btn("wgo", "target", t("移到使用的句子")) + btn("wcard", "cards", t("加入字卡")) + "</nav></div>").join("");
    b._ws = ws;
  }
  const wcard = (w) => ({ q: w.w + (w.ipa ? "\n\n" + w.ipa : ""), a: [w.z, w.say && t("念法：{s}", { s: w.say }), w.ex || (K.cur().parts.flatMap((p) => p.lines).map((l) => PR.talkPlain(l.t)).find((s) => s.toLowerCase().includes(w.w.toLowerCase())) || "")].filter(Boolean).join("\n\n") });

  /* ---------- 論文頁面 ---------- */
  function pageTab(b) {
    const parts = cur().parts, p = parts.find((x) => x.id === S().part) || parts[0], list = Array.from(new Set(p.pages.concat(p.lines.map((l) => l.page).filter(Boolean)))).sort((x, y) => x - y);
    if (!pg || (!rect && !list.includes(pg) && b._part !== p.id)) pg = list[0] || 1; b._part = p.id;
    const all = list.includes(pg) ? list : list.concat(pg);
    b.innerHTML = '<div class="tlk-pgs">' + all.map((n) => '<button type="button" data-pn="' + n + '" class="' + (n === pg ? "on" : "") + '">' + n + "</button>").join("") + '</div><div class="tlk-pi">' + btn("open", "expand", t("在閱讀頁開啟")) + '<img alt="" src="' + esc(PR.pageImg(pg, 1600)) + '">' + (rect ? '<i style="left:' + rect[0] * 100 + "%;top:" + rect[1] * 100 + "%;width:" + (rect[2] - rect[0]) * 100 + "%;height:" + (rect[3] - rect[1]) * 100 + '%"></i>' : "") + "</div>";
    if (rect) { const im = b.querySelector("img"), go = () => { const d = b.querySelector(".tlk-pi"); if (d && rect) d.parentElement.scrollTo({ top: Math.max(0, rect[1] * im.offsetHeight - 60) }); }; if (im.complete) go(); else im.addEventListener("load", go, { once: true }); }
  }

  /* ---------- 校對結果 ---------- */
  function fix(b) {
    const x = cur(), c = x.checked, rows = K.fixed(x), K_ = { en: t("英文"), zh: t("說法"), fact: t("內容") };
    b.innerHTML = '<header class="tlk-sh"><b>' + (rows.length ? t("已修改 {n} 句", { n: rows.length }) : t("沒有需要修改的句子")) + "</b>" + (c && c.model ? "<em>" + esc(c.model) + "</em>" : "") + '<span class="grow"></span>' + btn("recheck", "redo", t("重新校對")) + "</header>" +
      rows.map((f) => '<div class="tlk-fx" data-fi="' + f.id + '"><header><i class="k-' + f.kind + '">' + (K_[f.kind] || "") + "</i><p>" + esc(f.why) + "</p></header><s" + (K.en() ? ' lang="en"' : "") + ">" + diff(f.was, f.t)[0] + "</s><b" + (K.en() ? ' lang="en"' : "") + ">" + diff(f.was, f.t)[1] + "</b><nav>" + btn("fgo", "target", t("移到這一句")) + (K.textOf(f.id).t === f.t ? btn("fundo", "undo2", t("改回原句")) : "") + "</nav></div>").join("");
  }
  /* 頭尾一樣的字淡掉，只看得到真的改的那一段 */
  function diff(a, b) {
    const en = K.en(), cut = (s) => (en ? PR.talkPlain(s).split(" ") : Array.from(PR.talkPlain(s))), x = cut(a), y = cut(b), j = en ? " " : ""; let i = 0, k = 0;
    while (i < x.length && i < y.length && x[i] === y[i]) i++; while (k < x.length - i && k < y.length - i && x[x.length - 1 - k] === y[y.length - 1 - k]) k++;
    return [x, y].map((r) => '<span class="dim">' + esc(r.slice(0, i).join(j)) + "</span>" + (i ? j : "") + "<mark>" + esc(r.slice(i, r.length - k).join(j)) + "</mark>" + (k ? j : "") + '<span class="dim">' + esc(r.slice(r.length - k).join(j)) + "</span>");
  }

  /* ---------- 選起來的字 ---------- */
  let pop = null, seq = 0;
  const shut = () => { if (!pop) return false; const p = pop; seq++; pop = null; p.classList.remove("on"); setTimeout(() => p.remove(), 160); return true; };
  function picked() {
    const g = getSelection(), s = g && !g.isCollapsed ? g.toString().replace(/\s+/g, " ").trim() : "", n = g && g.anchorNode && (g.anchorNode.nodeType === 1 ? g.anchorNode : g.anchorNode.parentElement);
    if (!s || !n || !K.el || !K.el.contains(n) || !n.closest(".tlk-t, .tlk-z, .tlk-m, .tlk-s, .tlk-q")) return null;
    return { s: s.slice(0, 400), r: g.getRangeAt(0).getBoundingClientRect(), line: n.closest("[data-l]"), en: !/[㐀-鿿]/.test(s) };
  }
  function bubble() {
    const p = picked(); if (!p) return shut();
    if (!pop) { pop = PR.el("div", { class: "tlk-pop", role: "toolbar" }); K.el.append(pop); }
    pop._p = p; pop.innerHTML = btn("psay", "speak", t("朗讀")) + (p.en && p.s.split(" ").length <= 6 ? btn("pword", "l-languages", t("查單字")) : "") + btn("pcard", "cards", t("加入字卡")) + btn("pask", "chats", t("討論選取的文字"));
    place(p.r); const me = pop; requestAnimationFrame(() => me.classList.add("on"));
  }
  function place(r) { const w = pop.offsetWidth, h = pop.offsetHeight, x = Math.max(12, Math.min(innerWidth - w - 12, r.left + r.width / 2 - w / 2)), y = r.top - h - 10 > 60 ? r.top - h - 10 : r.bottom + 10; pop.style.left = x + "px"; pop.style.top = y + "px"; }
  async function lookup(p) {
    const my = ++seq, line = p.line && K.find(p.line.dataset.l), s = line ? line.t : p.s; pop.classList.add("big"); pop.innerHTML = '<div class="tlk-lk"><b lang="en">' + esc(p.s) + '</b><i class="orb busy"></i></div>'; place(p.r);
    let w; const known = words().find((x) => x.w.toLowerCase() === p.s.toLowerCase());
    try { w = await PR.aiJob(url + "/word", { w: p.s, s, model: K.model() }, {}); if (known) { w.ipa = known.ipa; w.say = known.say; } } catch (e) { if (my === seq) shut(); return PR.toast(esc(e.message)); }
    if (my !== seq || !pop) return; pop._w = w;
    pop.innerHTML = '<div class="tlk-lk"><header><b lang="en">' + esc(w.w) + "</b><span>" + esc(w.ipa) + "</span></header><em>" + beat(w.say) + "</em><p>" + esc(w.z) + "</p>" + (w.ex ? '<p lang="en" class="x">' + esc(w.ex) + "</p><small>" + esc(w.ex_z) + "</small>" : "") + (w.note ? '<p class="n">' + esc(w.note) + "</p>" : "") + "<nav>" + btn("lsay", "speak", t("朗讀")) + btn("lcard", "cards", t("加入字卡")) + "</nav></div>"; place(p.r);
  }

  K.side = {
    draw, here: at, ops, part() { rect = null; pg = 0; if (box && S().side === "page") redraw(); },
    page(n, r) { pg = n; rect = r; redraw(); }, focus() { const x = box && box.querySelector(".tlk-qf textarea"); if (x) x.focus(); }, ask, hide: shut, beat,
  };

  document.addEventListener("submit", (e) => { const f = e.target.closest && e.target.closest(".tlk-qf"); if (!f) return; e.preventDefault(); if (live) return live.c.abort(); const x = f.querySelector("textarea"), v = x.value, Q = S().quote; if (v.trim()) { x.value = S().typed = S().quote = ""; PR.autosize(x); ask(v, Q); } });
  document.addEventListener("input", (e) => { if (e.target.matches && e.target.matches(".tlk-qf textarea")) { S().typed = e.target.value; PR.autosize(e.target); } });
  /* 回答裡的「第 7 頁」「圖 2」：在右邊的論文頁面看，不去翻底下的閱讀頁。放在 window 最前面，才搶得在閱讀頁自己的處理之前 */
  addEventListener("click", (e) => {
    const a = K.el && K.el.contains(e.target) && e.target.closest && e.target.closest(".md a.pgref, .md a.xref"); if (!a) return; e.preventDefault(); e.stopImmediatePropagation(); if (PR.hidePopover) PR.hidePopover();
    const L = (PR.state && PR.state.layout) || {}, id = a.dataset.anchor || ((PR.xindex || {})[a.dataset.kind] || {})[a.dataset.key], b = (PR.blockById || {})[id] || {}, n = +a.dataset.page || (L[id] || {}).page || b.page; if (!n) return;
    if (S().mode !== "script") K.mode("script"); S().side = "page"; K.side_(); K.side.page(n, null);
  }, true);
  document.addEventListener("mouseup", (e) => { if (!K.el || !K.el.contains(e.target) || (pop && pop.contains(e.target))) return; setTimeout(bubble, 0); });
  document.addEventListener("mousedown", (e) => { if (pop && !pop.contains(e.target)) { seq++; shut(); } else if (pop && !pop.classList.contains("big")) e.preventDefault(); });
  document.addEventListener("click", async (e) => {
    if (!K.el || !K.el.contains(e.target) || !cur()) return;
    const c = (s) => e.target.closest(s), a = c("[data-sd]"), st = c("[data-st]"), sq = c("[data-sq]"), ct = c("[data-cat]"), pn = c("[data-pn]");
    if (st) { S().side = st.dataset.st; K.keep({ side: st.dataset.st }); if (st.dataset.st !== "page") rect = null; return K.side_(); }
    if (sq) return ask(ASK[sq.dataset.sq]);
    if (ct) { cat = cat === ct.dataset.cat ? "" : ct.dataset.cat; find = ""; return redraw(); }
    if (pn) { pg = +pn.dataset.pn; rect = null; return redraw(); }
    if (!a) return;
    const k = a.dataset.sd, s = c(".tlk-s"), wd = c(".tlk-wd"), w = wd && box.querySelector(".tlk-sb")._ws[+wd.dataset.i], fx = c(".tlk-fx"), op = c(".tlk-op");
    if (k === "noat") { if (S().quote) { S().quote = ""; return at(); } S().at = ""; K.qa(".tlk-l.at").forEach((x) => x.classList.remove("at")); return at(); }
    if (k === "model") return PR.chatModel.menu(a);
    if (k === "goto") { if (a.dataset.id && K.find(a.dataset.id)) K.goLine(a.dataset.id); return; }
    if (k === "apply") { const o = opOf(op.dataset.op); if (o && stateOf(o) === "go") K.apply(o); return ops(); }
    if (k === "applyall") { const m = cur().chat.find((x) => x.id === a.dataset.m); let last = null; blocksOf(m).forEach((b) => { if (b.k === "op" && stateOf(b) === "go") last = K.apply(b, true) || last; }); if (last) K.shine(last.ids); return ops(); }
    if (k === "forget") { const m = c(".tlk-m").dataset.m; cur().chat = cur().chat.filter((x) => x.id !== m); redraw(); return PR.api(url, { method: "POST", body: { op: "forget", id: cur().id, msg: m } }).catch(() => {}); }
    if (s) { const v = s.dataset.phrase; if (k === "hear") return K.sayList([{ t: v, en: !/[㐀-鿿]/.test(v) }]); if (k === "put") { const id = K.add(S().at && K.find(S().at) ? S().at : "", v, s.dataset.z); if (PR.flyTo) { const to = K.q('[data-l="' + id + '"]'); if (to) PR.flyTo(fly(s), to, { text: v, color: "#fff6cf" }); } return; } if (k === "card") return K.toCards([{ q: v, a: [s.dataset.z, s.dataset.w].filter(Boolean).join("\n\n") }], fly(s)); }
    if (w) { if (k === "wsay" || k === "wslow") return K.sayList([{ t: w.w, en: true }], { rate: k === "wslow" ? 0.55 : 0.9 }); if (k === "wcard") return K.toCards([wcard(w)], fly(wd)); if (k === "wgo") { const l = cur().parts.flatMap((p) => p.lines).find((x) => PR.talkPlain(x.t).toLowerCase().includes(w.w.toLowerCase())); if (l) K.goLine(l.id); return; } }
    if (k === "cardall") return K.toCards(box.querySelector(".tlk-sb")._ws.map(wcard), fly(a));
    if (k === "open") { const n = pg; PR.closeTalk(); if (PR.rememberPdfSpot) PR.rememberPdfSpot(); return PR.goToPage ? PR.goToPage(n) : PR.openPage(n); }
    if (k === "recheck") return K.q('[data-ta="check"]') && K.check();
    if (fx) { const id = fx.dataset.fi; if (k === "fundo") return K.unfix(id); if (k === "fgo") return K.shine([id]); }
    if (!pop) return; const p = pop._p;
    if (k === "psay") return K.sayList([{ t: p.s, en: p.en }]);
    if (k === "pword") return lookup(p);
    if (k === "pcard") { const l = p.line && K.find(p.line.dataset.l); shut(); return K.toCards([{ q: p.s, a: l ? [l.z, PR.talkPlain(l.t)].filter(Boolean).join("\n\n") : p.s, page: l && l.page }], { left: p.r.left, top: p.r.top, width: Math.max(120, p.r.width), height: 60 }); }
    if (k === "pask") { if (p.line && !/:/.test(p.line.dataset.l)) S().at = p.line.dataset.l; S().side = "chat"; K.side_(); S().quote = p.s; at(); shut(); return K.side.focus(); }
    if (k === "lsay") return K.sayList([{ t: pop._w.w, en: true }], { rate: 0.8 });
    if (k === "lcard") { const x = pop._w, r = pop.getBoundingClientRect(); shut(); return K.toCards([{ q: x.w + "\n\n" + x.ipa, a: [x.z, t("念法：{s}", { s: x.say }), x.ex && x.ex + "\n" + x.ex_z, x.note].filter(Boolean).join("\n\n") }], { left: r.left, top: r.top, width: r.width, height: Math.min(130, r.height) }); }
  });
})(window.PR);
