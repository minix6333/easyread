/* 講稿的純函式（tests/test_talk.cjs）：朗讀標記、討論裡的區塊、套用修改、匯出成 Markdown、英文常見錯誤。畫面在 talk.js。
   講稿的一句 {id, t, z, src, page, fig, tip}；英文的 t 帶朗讀標記：「 / 」停一下、**重讀**。 */
(function (PR) {
  "use strict";
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  PR.talkPlain = (t) => String(t || "").replace(/\*\*/g, "").replace(/\s\/(?=\s|$)/g, " ").replace(/\s+/g, " ").trim();
  /* 標出停頓和重讀 */
  PR.talkMarks = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/\s\/(?=\s|$)/g, ' <i class="tlk-br"></i>');
  PR.talkTime = (s) => Math.floor(s / 60) + ":" + String(Math.round(s % 60)).padStart(2, "0");
  /* 念起來幾秒：英文一分鐘 105 個字、中文 175 個字（英文字一個算兩個） */
  PR.talkSec = function (text, en) {
    const s = PR.talkPlain(text);
    return en ? (s ? s.split(" ").length : 0) / 1.75 : ((s.match(/[㐀-鿿]/g) || []).length + 2 * (s.match(/[A-Za-z][A-Za-z\-']*|\d[\d.,%]*/g) || []).length) / 2.9;
  };
  PR.talkPartSec = (p, en) => Math.max(5, Math.round((p.lines.reduce((a, x) => a + PR.talkSec(x.t, en), 0) + (p.next ? PR.talkSec(p.next.t, en) : 0)) / 5) * 5);

  /* 討論的回答切成一段一段：一般文字、改講稿的區塊（```script）、可以直接用的說法（```say）。map：代號 → 句子的 id */
  const paged = (s) => { const m = /\s*[（(]p\.\s?(\d+)[)）]\s*$/.exec(s); return m ? [s.slice(0, m.index).trim(), +m[1]] : [s.trim(), 0]; };
  PR.talkBlocks = function (text, map) {
    const out = [], re = /```(script|say)[^\n]*\n([\s\S]*?)(?:\n?```|$)/g;
    const md = (s) => {
      let buf = [];
      const flush = () => { const t = buf.join("\n").trim(); if (t) out.push({ k: "md", t }); buf = []; };
      for (const l of s.split("\n")) {  // 沒照格式、直接寫「[2-3] 新的句子」：當成換掉那一句
        const m = /^\s*(?:[-*]\s*)?\[(\d+-\d+)\]\s+(\S.*)$/.exec(l);
        if (m && map && map[m[1]] && m[2].length > 12) { flush(); const [t, page] = paged(m[2]); out.push({ k: "op", op: "replace", code: m[1], at: map[m[1]], lines: [Object.assign({ t, z: "" }, page ? { page } : {})] }); } else buf.push(l);
      }
      flush();
    };
    let at = 0;
    for (let m; (m = re.exec(text));) {
      md(text.slice(at, m.index)); at = re.lastIndex;
      const open = !/```$/.test(m[0]), rows = m[2].split("\n").map((x) => x.trim()).filter(Boolean);
      if (m[1] === "say") {
        const items = rows.map((r) => r.replace(/^[-*]\s+/, "").split(/\s*[|｜]\s*/)).filter((r) => r[0]);
        if (items.length) out.push({ k: "say", rows: items.map((r) => [r[0], r[1] || "", r[2] || ""]), open });
        continue;
      }
      let op = null;
      for (const r of rows) {
        const h = /^@(replace|after|before|delete)\s+\[?(\d+-\d+)\]?/.exec(r);
        if (h) { op = { k: "op", op: h[1], code: h[2], at: (map || {})[h[2]] || "", lines: [], open }; out.push(op); continue; }
        if (!op) continue;
        if (/^=\s/.test(r) && op.lines.length) { const l = op.lines[op.lines.length - 1]; l.z = (l.z ? l.z + " " : "") + r.replace(/^=\s+/, ""); continue; }
        const [t, page] = paged(r.replace(/^\[\d+-\d+\]\s*/, ""));
        if (t) op.lines.push(Object.assign({ t, z: "" }, page ? { page } : {}));
      }
    }
    md(text.slice(at));
    return out.filter((x) => x.k !== "op" || x.op === "delete" || x.lines.length || x.open);
  };

  /* 找一句在哪：[第幾段, 第幾句]；找不到回 null */
  PR.talkFind = function (parts, id) {
    for (let i = 0; i < parts.length; i++) { const j = parts[i].lines.findIndex((x) => x.id === id); if (j >= 0) return [i, j]; }
    return null;
  };
  let seq = 0;
  PR.talkId = (k) => k + (Date.now().toString(36) + (++seq).toString(36) + Math.floor(Math.random() * 1296).toString(36)).slice(-10);
  /* 套用一個修改，直接改 parts；回 {ids: 新的句子, gone: 拿掉的句子}；那一句已經不在了回 null */
  PR.talkApply = function (parts, op) {
    const at = PR.talkFind(parts, op.at);
    if (!at) return null;
    const [i, j] = at, was = parts[i].lines[j];
    const lines = op.op === "delete" ? [] : op.lines.map((x) => Object.assign({ src: was.src || "paper" }, was.page ? { page: was.page } : {}, x, { id: PR.talkId("l") }));
    if (op.op === "replace" && lines.length) { lines[0].id = was.id; if (was.fig && !lines[0].fig) lines[0].fig = was.fig; }  // 第一句沿用原本的：頁碼、圖還在
    const cut = op.op === "replace" || op.op === "delete" ? 1 : 0;
    parts[i].lines.splice(op.op === "after" ? j + 1 : j, cut, ...lines);
    return { ids: lines.map((x) => x.id), gone: cut ? [was] : [] };
  };

  /* 三方合併：base 是上次存好的、mine 是手上的、theirs 是別處（別的視窗、另一台、校對）存的。
     一句一句比：我改過的用我的，沒改過的用別處的；順序和增減也一樣，兩邊新加的都留著 */
  PR.talkMerge = function (base, mine, theirs) {
    const J = JSON.stringify, lines = (ps) => new Map(ps.flatMap((p) => p.lines.map((x) => [x.id, x]))), parts = (ps) => new Map(ps.map((p) => [p.id, p]));
    const B = lines(base), M = lines(mine), T = lines(theirs), bp = parts(base), mp = parts(mine), tp = parts(theirs), shape = (ps) => J(ps.map((p) => [p.id, p.lines.map((x) => x.id)]));
    const line = (id) => { const b = B.get(id), m = M.get(id), t = T.get(id); return !m ? t : !t ? m : J(m) !== J(b) ? m : t; };
    const moved = shape(mine) !== shape(base), kept = (id) => !(B.has(id) && !T.has(id) && J(M.get(id)) === J(B.get(id)));  // 別處刪掉、我也沒改過的：跟著刪
    const out = (moved ? mine : theirs).map((p) => {
      const b = bp.get(p.id) || {}, m = mp.get(p.id), t = tp.get(p.id), o = Object.assign({}, t || m, { lines: p.lines.filter((x) => !moved || kept(x.id)).map((x) => line(x.id)) });
      if (m && t) for (const k of ["t", "z", "ask", "cue", "cut", "next"]) { const v = J(m[k]) !== J(b[k]) ? m[k] : t[k]; if (v === undefined) delete o[k]; else o[k] = v; }
      return o;
    });
    if (moved) theirs.forEach((p) => p.lines.forEach((x, j) => {  // 別處新加的句子：接在它原本前一句的後面
      if (B.has(x.id) || M.has(x.id)) return;
      const pv = p.lines[j - 1], at = pv && PR.talkFind(out, pv.id), to = at ? out[at[0]] : out.find((y) => y.id === p.id); if (to) to.lines.splice(at ? at[1] + 1 : 0, 0, x);
    }));
    return out;
  };

  /* 存成筆記、複製用的 Markdown。o：{zh 要不要中文, id 文件代號, text 固定的字（翻譯過）} */
  PR.talkMd = function (t, o) {
    o = o || {};
    const en = t.lang === "en", link = (p) => (p && o.id ? " [p." + p + "](/read/" + o.id + "#page=" + p + ")" : ""), safe = (s) => (en ? s.replace(/\$/g, "\\$") : s), out = [];
    if (t.one) out.push("> " + t.one);
    t.parts.forEach((p, i) => {
      out.push("## " + (i + 1) + ". " + p.t + (en && p.z ? "（" + p.z + "）" : ""), "*" + PR.talkTime(p.sec) + (p.ask ? " · " + p.ask : "") + "*");  // i18n-ok 標點
      let two = [];
      const flush = () => { if (two.length) out.push(two.join("\n")); two = []; };
      p.lines.forEach((x) => { out.push(safe(PR.talkPlain(x.t)) + link(x.page)); if (en && o.zh !== false && x.z) { two.push("> " + x.z); flush(); } });
      if (p.next) { out.push("→ " + safe(PR.talkPlain(p.next.t))); if (en && o.zh !== false && p.next.z) out.push("> " + p.next.z); }
    });
    const w = (t.words || []).filter((x) => x.w);
    if (en && w.length && o.words) out.push("## " + o.words, "| " + o.head.join(" | ") + " |\n| --- | --- | --- | --- |\n" + w.map((x) => "| " + [x.w, x.ipa, x.say, x.z].map((s) => String(s || "").replace(/\|/g, "/")).join(" | ") + " |").join("\n"));
    return out.join("\n\n") + "\n";
  };

  /* ---------- 英文常見錯誤 ----------
     只收改法很確定的：[找什麼, 換成什麼（空的＝只提醒）, 為什麼]。讀者自己改過的英文句子馬上看一遍，AI 之後再校對。 */
  const V = "(?:is|are|was|were)";
  const RULES = [
    [/\b(discuss|mention|emphasize)(es|s|ed|d|ing)?\s+about\b/gi, "$1$2", "discuss、mention、emphasize 後面直接接受詞，不加 about"],  // i18n-ok
    [/\b(although|though)\b([^.?!;]*),\s*but\b/gi, "$1$2,", "although 和 but 只用一個"],  // i18n-ok
    [/\b(because|since)\b([^.?!;]*),\s*so\b/gi, "$1$2,", "because 和 so 只用一個"],  // i18n-ok
    [/\bthe\s+(Figure|Table|Equation|Section|Algorithm)\s+(\d+)/g, "$1 $2", "有編號的圖表前面不加 the"],  // i18n-ok
    [/\ba research\b/gi, "a study", "research 不可數"], [/\b(re)searches\b(?=\s+(?:show|on|about|in|have|are|suggest))/g, "$1search", "research 不可數"],  // i18n-ok
    [/\b(evidence|information|software|knowledge|feedback|equipment)s\b/gi, "$1", "這個字不可數，不加 s"],  // i18n-ok
    [/\bin details\b/gi, "in detail", "固定說法是 in detail"],  // i18n-ok
    [new RegExp("\\b" + V + " lack of\\b", "gi"), "lacks", "lack 在這裡是動詞"],  // i18n-ok
    [/\bthe reason is because\b/gi, "the reason is that", "reason 後面用 that"],  // i18n-ok
    [/\bfrom this (figure|table|result),? we can (?:know|see)\b/gi, "this $1 shows", "直接說這張圖顯示什麼"],  // i18n-ok
    [/\blet'?s see\s+(?=Figure|Table|the figure|the table)/gi, "let's look at ", "看圖用 look at"],  // i18n-ok
    [/(^|[.!?]\s+)Compare (with|to)\b(?=[^.?!]*,)/g, "$1Compared $2", "這裡要用過去分詞 Compared"],  // i18n-ok
    [new RegExp("\\b" + V + " consist(?:s|ed)? of\\b", "gi"), "consists of", "consist 本身是動詞，前面不加 is"],  // i18n-ok
    [new RegExp("\\b(" + V + ") base on\\b", "gi"), "$1 based on", "要用 based"],  // i18n-ok
    [/\bdivided? (it |them |the \w+ )?to (two|three|four|five|several|\d+)\b/gi, "divide $1into $2", "分成幾份用 into"],  // i18n-ok
    [/\bsimilar with\b/gi, "similar to", "similar 後面接 to"], [/\bdifferent with\b/gi, "different from", "different 後面接 from"],  // i18n-ok
    [/\bthe reason of\b/gi, "the reason for", "reason 後面接 for"], [/\bthe solution of (?=th|a |this)/gi, "the solution to ", "solution 後面接 to"],  // i18n-ok
    [/\btrained (?:by|in|with) (?=(?:the )?(?:ImageNet|COCO|CIFAR|MNIST|dataset|training set))/g, "trained on ", "在資料集上訓練用 on"],  // i18n-ok
    [/\bappl(y|ied|ies) (it|them|this|that|the \w+) on\b/gi, "appl$1 $2 to", "apply … to"],
    [/\b[Ii]n page (\d+)/g, "on page $1", "頁碼用 on"], [/\bin the slide\b/gi, "on the slide", "投影片用 on"], [/\bin the (left|right)(?= |,|\.|$)(?! panel| column| figure| side of)/gi, "on the $1", "左邊、右邊用 on"],  // i18n-ok
    [/\bby this way\b/gi, "in this way", "固定說法是 in this way"], [/\bin the same time\b/gi, "at the same time", "固定說法是 at the same time"],  // i18n-ok
    [/\bhere has\b/gi, "there is", "有什麼用 there is"], [/(^|[.!?]\s+)At last,/g, "$1Finally,", "最後一點用 Finally；at last 是「終於」"],  // i18n-ok
    [/\bon the contrary\b/gi, "in contrast", "兩者相比用 in contrast；on the contrary 是否定剛說的話"],  // i18n-ok
    [/\bso-called\b/gi, "", "so-called 聽起來像是在懷疑，可以改成 what they call"],  // i18n-ok
    [/\bmore (better|faster|easier|smaller|larger|bigger|higher|lower|simpler|stronger|cheaper|slower|harder)\b/gi, "$1", "已經是比較級，不加 more"],  // i18n-ok
    [/\bless (parameters|samples|labels|images|layers|errors|steps|models|features|tokens|examples|classes|parameters|rounds|methods)\b/gi, "fewer $1", "可以數的用 fewer"],  // i18n-ok
    [/\bspeed (is|becomes|gets) (faster|slower)\b/gi, "speed $1 higher", "速度用 high、low；或直接說 it's faster"], [/\bcost (is|becomes|gets) cheaper\b/gi, "cost $1 lower", "成本用 lower；或直接說 it's cheaper"],  // i18n-ok
    [/\bwe propose\b/gi, "they propose", "這是別人的論文，主詞用 they"], [/\bour (method|model|approach|framework|results|experiments|paper)\b/gi, "their $1", "這是別人的論文，用 their"],  // i18n-ok
    [/\b(?:the )?experiments? proves?\b/gi, "the experiments show", "實驗用 show 或 suggest；prove 用在數學證明"],  // i18n-ok
    [/(^|[.!?]\s+)How to ([^.?!]*)\?/g, "", "直接問句要有主詞，例如 How do they …"], [/(^|[.!?]\s+)Why (they|it|the authors|we) (?!do|did|does|is|are)(\w+)/g, "$1Why do $2 $3", "直接問句要加 do 或 did"],  // i18n-ok
    [/\b([Aa])n ((?!hour|honest|heir)[bcdfgjklmnpqrstvwxyz][a-z]+)\b/g, "$1 $2", "後面是子音，用 a"], [/\b([Aa]) ((?!one\b|once\b|one-|eu)[aeio][a-z]+)\b/g, "$1n $2", "後面是母音，用 an"],  // i18n-ok
    [/\b(\w+) \1\b(?<!had had|that that)/gi, "$1", "同一個字寫了兩次"],  // i18n-ok
  ];
  /* text：沒有朗讀標記的一句話。回 [{at, len, was, to（空的＝只提醒）, why}] */
  PR.talkLint = function (text) {
    const s = String(text || ""), out = [];
    for (const [re, to, why] of RULES) {
      re.lastIndex = 0;
      for (let m; (m = re.exec(s));) {
        let now = to.replace(/\$(\d)/g, (_, k) => m[k] || "");  // 後面看的那幾個字不在 m[0] 裡：自己填，不能再比對一次
        if (now && /^[A-Z]/.test(m[0]) && /^[a-z]/.test(now)) now = now[0].toUpperCase() + now.slice(1);
        if (now !== m[0]) out.push({ at: m.index, len: m[0].length, was: m[0], to: now, why });
        if (!m[0].length) re.lastIndex++;
      }
    }
    for (const x of s.split(/(?<=[.!?])\s+/)) { const n = x.trim().split(/\s+/).length; if (n > 24) out.push({ at: s.indexOf(x), len: x.length, was: x, to: "", why: "long", n }); }
    return out.sort((a, b) => a.at - b.at);
  };
})(window.PR = window.PR || {});
