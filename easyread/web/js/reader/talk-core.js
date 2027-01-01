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
    if (op.op === "replace" && lines.length) { lines[0].id = was.id; if (was.fig) for (const x of lines) if (!x.fig) x.fig = was.fig; }  // 一句換成好幾句：都還是對著同一張圖
    const cut = op.op === "replace" || op.op === "delete" ? 1 : 0;
    parts[i].lines.splice(op.op === "after" ? j + 1 : j, cut, ...lines);
    return { ids: lines.map((x) => x.id), gone: cut ? [was] : [] };
  };

  /* 三方合併：base 是上次存好的、mine 是手上的、theirs 是別處（別的視窗、另一台、校對）存的。
     一句一句比：我改過的用我的，沒改過的用別處的。順序和增減：我動過就照我的，沒動過照別處的，另一邊新加的接在它原本前一個的後面。
     我刪掉的就是刪掉；別處刪掉的，我剛改過才留著。 */
  PR.talkMerge = function (base, mine, theirs) {
    const J = JSON.stringify, by = (a) => new Map(a.map((x) => [x.id, x])), flat = (ps) => by(ps.flatMap((p) => p.lines)), shape = (ps) => J(ps.map((p) => [p.id, p.lines.map((x) => x.id)]));
    const B = flat(base), M = flat(mine), T = flat(theirs), bp = by(base), mp = by(mine), tp = by(theirs), FIELDS = ["t", "z", "ask", "cue", "cut", "pages", "next"];
    const mineOf = (id) => J(M.get(id)) !== J(B.get(id)), keep = (id) => (M.has(id) ? T.has(id) || !B.has(id) || mineOf(id) : !B.has(id));
    const touched = (p) => FIELDS.some((k) => J(p[k]) !== J((bp.get(p.id) || {})[k])) || p.lines.some((x) => mineOf(x.id)), keepPart = (id) => (mp.has(id) ? tp.has(id) || !bp.has(id) || touched(mp.get(id)) : !bp.has(id));
    const lines = (p) => p.lines.filter((x) => keep(x.id)).map((x) => (!M.has(x.id) ? x : !T.has(x.id) || mineOf(x.id) ? M.get(x.id) : T.get(x.id)));
    const part = (p) => {
      const b = bp.get(p.id) || {}, m = mp.get(p.id), t = tp.get(p.id), o = Object.assign({}, t || m, { lines: lines(p) });
      if (m && t) for (const k of FIELDS) { const v = J(m[k]) !== J(b[k]) ? m[k] : t[k]; if (v === undefined) delete o[k]; else o[k] = v; }
      return o;
    };
    const moved = shape(mine) !== shape(base), other = moved ? theirs : mine, out = (moved ? mine : theirs).filter((p) => keepPart(p.id)).map(part);
    other.forEach((p, i) => {  // 另一邊才有的段落
      if (out.some((x) => x.id === p.id) || !keepPart(p.id) || (moved ? mp : tp).has(p.id)) return;
      let k = i - 1, at = -1; while (k >= 0 && at < 0) { const id = other[k--].id; at = out.findIndex((x) => x.id === id); }
      out.splice(at + 1, 0, part(p));
    });
    const have = new Set(out.flatMap((p) => p.lines.map((x) => x.id)));
    other.forEach((p) => p.lines.forEach((x, j) => {  // 另一邊才有的句子
      if (have.has(x.id) || !keep(x.id)) return;
      let k = j - 1, at = null; while (k >= 0 && !at) at = PR.talkFind(out, p.lines[k--].id);
      const to = at ? out[at[0]] : out.find((y) => y.id === p.id); if (!to) return;
      have.add(x.id); to.lines.splice(at ? at[1] + 1 : 0, 0, x);
    }));
    return out;
  };

  /* 英文改了幾個字：沒改到的地方，停頓和重讀的標記留著。was 帶標記、now 是改好的字 */
  PR.talkKeep = function (was, now) {
    const a = [], b = String(now || "").trim().split(/\s+/).filter(Boolean); let on = 0, g = 0;
    for (const w of String(was || "").trim().split(/\s+/)) {
      if (w === "/") { if (a.length) a[a.length - 1].stop = true; continue; }
      const n = (w.match(/\*\*/g) || []).length, grp = on || (n ? ++g : 0);
      a.push({ raw: w, w: w.replace(/\*\*/g, ""), g: grp, n }); if (n % 2) on = on ? 0 : grp;
    }
    let i = 0, k = 0; while (i < a.length && i < b.length && a[i].w === b[i]) i++; while (k < a.length - i && k < b.length - i && a[a.length - 1 - k].w === b[b.length - 1 - k]) k++;
    const lost = new Set(a.slice(i, a.length - k).filter((x) => x.n).map((x) => x.g)), put = (x) => (lost.has(x.g) ? x.w : x.raw) + (x.stop ? " /" : "");  // 重讀的頭或尾被改掉了：那一組就不標
    return a.slice(0, i).map(put).concat(b.slice(i, b.length - k), a.slice(a.length - k).map(put)).join(" ");
  };

  /* 複製用的純文字：段名和時間一行，句子一句一行，英文稿的中文接在下一行 */
  PR.talkText = function (t, o) {
    const zh = t.lang === "en" && !(o && o.zh === false), row = (x) => PR.talkPlain(x.t) + (zh && x.z ? "\n" + x.z : "");
    return (t.one ? t.one + "\n\n" : "") + t.parts.map((p, i) => [(i + 1) + ". " + p.t + (zh && p.z ? "（" + p.z + "）" : "") + "　" + PR.talkTime(p.sec)].concat(p.lines.map(row), p.next ? [row(p.next)] : []).join(zh ? "\n\n" : "\n")).join("\n\n\n") + "\n";  // i18n-ok 標點
  };
  /* 存成筆記用的 Markdown。o：{zh 要不要中文, id 文件代號, text 固定的字（翻譯過）} */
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
     只收改法很確定的：[找什麼, 換成什麼（字串、函式；空的＝只提醒）, 為什麼]。讀者自己改過的英文句子馬上看一遍，AI 之後再校對。
     他看不出英文對不對，所以寧可漏掉也不能把對的改錯：有正確用法的（what they mention about…、in the right order、a research question）一律先排除。 */
  const be = (is, are, was) => (m) => (/^is$/i.test(m[1]) ? is : /^are$/i.test(m[1]) ? are : was);
  const RULES = [
    [/(?<!\b(?:what|nothing|anything|something|little|much|is|are|was|were|be|been|not)\b[^.?!,;]{0,30})\b(discuss|mention|emphasize)(es|s|ed|d|ing)?\s+about\b/gi, "$1$2", "discuss、mention、emphasize 後面直接接受詞，不加 about"],  // i18n-ok
    [/\b(introduc)(e|es|ed|ing)\s+about\b/gi, "$1$2", "introduce 後面直接接受詞，不加 about"],  // i18n-ok
    [/(?<=^|[.!?]\s+)(Although|Though|Even though)\b([^.?!;,]*),\s*but\b/g, "$1$2,", "although 和 but 只用一個"],  // i18n-ok
    [/(?<=^|[.!?]\s+)(Because|Since)\b([^.?!;,]*),\s*so\b(?!\s+(?:that|far|much|many|called)\b)/g, "$1$2,", "because 和 so 只用一個"],  // i18n-ok
    [/\b[Tt]he\s+(Figure|Table|Equation|Section|Algorithm)\s+(\d+)(?=[,.;:)]|\s*$|\s+(?:shows?|is|are|illustrates?|gives?|lists?|compares?|on|in|and|we|you|they|it|below|above)\b)/g, "$1 $2", "有編號的圖表前面不加 the"],  // i18n-ok
    [/\ba research\b(?=\s*(?:[,.;:!?]|$)|\s+(?:on|about|that|which|into|by|from|and|in|to)\b)/gi, "a study", "research 不可數"],  // i18n-ok
    [/\b(many|some|several|previous|prior|recent|other|these|those|most|existing|related|past|two|three) researches\b/gi, "$1 studies", "research 不可數"],  // i18n-ok
    [/(?<=^|[.!?]\s+)Researches (?=(?:show|have|are|suggest|indicate|on|about)\b)/g, "Studies ", "research 不可數"],  // i18n-ok
    [/\b(evidence|information|software|knowledge|feedback|equipment)s\b/gi, "", "這個字不可數，不加 s"],  // i18n-ok
    [/(?<!\b(?:differ|differs|differed|differing|different|vary|varies|varied|only)\s+)\bin details\b/gi, "in detail", "固定說法是 in detail"],  // i18n-ok
    [/\bthere (is|are|was|were) lack of\b/gi, (m) => "there " + (/^w/i.test(m[1]) ? "was" : "is") + " a lack of", "這裡的 lack 是名詞，前面要加 a"],  // i18n-ok
    [/(?<!\bthere )\b(is|are|was|were) lack of\b/gi, be("lacks", "lack", "lacked"), "lack 在這裡是動詞"],  // i18n-ok
    [/\bthe reason is because\b/gi, "the reason is that", "reason 後面用 that"],  // i18n-ok
    [/\bfrom this (figure|table|result|plot),? we can (?:know|see)\b/gi, "this $1 shows", "直接說這張圖顯示什麼"],  // i18n-ok
    [/\blet'?s see\s+(?=Figure|Table|the figure|the table)/gi, "let's look at ", "看圖用 look at"],  // i18n-ok
    [/\blet (me|us) to\b/gi, "let $1", "let 後面接原形動詞，不加 to"],  // i18n-ok
    [/(?<=^|[.!?]\s+)Compare (with|to)\b(?=[^.?!]*,)/g, "Compared $1", "這裡要用過去分詞 Compared"],  // i18n-ok
    [/\b(is|are|was|were) consist(?:s|ed|ing)? of\b/gi, be("consists of", "consist of", "consisted of"), "consist 本身是動詞，前面不加 is"],  // i18n-ok
    [/\b(is|are|was|were) depend on\b/gi, be("depends on", "depend on", "depended on"), "depend 本身是動詞，前面不加 is"],  // i18n-ok
    [/\bit's depends? on\b/gi, "it depends on", "depend 本身是動詞，前面不加 is"],  // i18n-ok
    [/\b(is|are|was|were) base on\b/gi, "$1 based on", "要用 based"],  // i18n-ok
    [/\b(divid(?:e|es|ed|ing)) (it |them |the \w+ )?to (two|three|four|five|six|several|\d+)\b/gi, "$1 $2into $3", "分成幾份用 into"],  // i18n-ok
    [/\bsimilar with\b(?! respect)/gi, "similar to", "similar 後面接 to"], [/\bdifferent with\b(?! respect)/gi, "different from", "different 後面接 from"],  // i18n-ok
    [/\b(superior|inferior) than\b/gi, "$1 to", "superior、inferior 後面接 to"], [/\boutperform(s|ed)? than\b/gi, "outperform$1", "outperform 後面直接接受詞"],  // i18n-ok
    [/\bthe reason of\b/gi, "the reason for", "reason 後面接 for"],  // i18n-ok
    [/\btrained (?:by|in) (?=(?:the )?(?:ImageNet|COCO|CIFAR|MNIST|dataset|training set))/g, "trained on ", "在資料集上訓練用 on"],  // i18n-ok
    [/\bappl(y|ied|ies|ying) (it|them|this|that|the \w+) on\b(?! top| demand| average| (?:a |an |the |one |two |\d+ )?(?:GPU|CPU|TPU|machine|device)s?\b)/gi, "appl$1 $2 to", "apply … to"],
    [/\bin page (\d+)/gi, "on page $1", "頁碼用 on"], [/\bin the slide\b(?! deck)/gi, "on the slide", "投影片用 on"], [/\bin the (left|right)(?=\s*(?:[,.;:]|$))/gi, "on the $1", "左邊、右邊用 on"],  // i18n-ok
    [/\bby this way\b/gi, "in this way", "固定說法是 in this way"], [/\bin the other hand\b/gi, "on the other hand", "固定說法是 on the other hand"],  // i18n-ok
    [/\bin the same time\b(?! (?:frame|period|step|span|window|slot|range|interval|budget|zone|limit|scale|as)\b)/gi, "at the same time", "固定說法是 at the same time"],  // i18n-ok
    [/\bas following\b(?=\s*(?:[:.,]|$))/gi, "as follows", "固定說法是 as follows"], [/\ba lots of\b/gi, "a lot of", "固定說法是 a lot of"],  // i18n-ok
    [/(?<=^|[.!?,]\s+)here has\b/gi, "", "有什麼用 there is 或 there are"], [/\bthere (?:have|has)\b(?! (?:been|to be|also been|always been|never been|recently been)\b)/gi, "", "有什麼用 there is 或 there are"],  // i18n-ok
    [/(?<=^|[.!?]\s+)At last,/g, "Finally,", "最後一點用 Finally；at last 是「終於」"],  // i18n-ok
    [/\bon the contrary\b/gi, "", "兩者相比用 in contrast；on the contrary 用來否定剛說的話"],  // i18n-ok
    [/\bso-called\b/gi, "", "so-called 聽起來像是在懷疑，可以改成 what they call"],  // i18n-ok
    [/\bcan be able to\b/gi, "can", "can 和 be able to 只用一個"],  // i18n-ok
    [/\bmore (better|faster|easier|smaller|larger|bigger|higher|lower|simpler|stronger|cheaper|slower|harder)\b(?=\s*(?:[.,;:!?]|$)|\s+(?:than|and|when|if|because|on|in|for|with|here|now)\b)/gi, "$1", "已經是比較級，不加 more"],  // i18n-ok
    [/\b(much )?less (parameters|samples|labels|images|layers|errors|steps|models|features|tokens|examples|classes|rounds|methods|words|operations)\b/gi, (m) => (m[1] ? "far fewer " : "fewer ") + m[2], "可以數的用 fewer"],  // i18n-ok
    [/\bone of the ((?:\w+ )?(?:reason|method|problem|limitation|model|baseline|dataset|idea|result|contribution))\b(?=\s*(?:[,.;:]|$)|\s+(?:is|was|that|which|in|for|of|here)\b)/gi, "one of the $1s", "one of the 後面用複數"],  // i18n-ok
    [/\bspeed (is|becomes|gets|was) faster\b/gi, "speed $1 higher", "速度用 high、low；或直接說 it's faster"], [/\bspeed (is|becomes|gets|was) slower\b/gi, "speed $1 lower", "速度用 high、low；或直接說 it's slower"],  // i18n-ok
    [/\bcost (is|becomes|gets|was) cheaper\b/gi, "cost $1 lower", "成本用 lower；或直接說 it's cheaper"],  // i18n-ok
    [/\bwe propose(d|s)?\b/gi, (m) => "they propose" + (m[1] === "d" ? "d" : ""), "這是別人的論文，主詞用 they"], [/\bour (method|model|approach|framework|results|experiments|paper)\b/gi, "their $1", "這是別人的論文，用 their"],  // i18n-ok
    [/\b((?:the )?experiments?) (proves?|proved)\b/gi, (m) => m[1] + (/d$/i.test(m[2]) ? " showed" : /s$/i.test(m[1]) ? " show" : " shows"), "實驗用 show 或 suggest；prove 用在數學證明"],  // i18n-ok
    [/(?<=^|[.!?]\s+)How to ([^.?!]*)\?/g, "", "直接問句要有主詞，例如 How do they …"],  // i18n-ok
    [/(?<=^|[.!?]\s+)Why (they|we|the authors) (use|need|want|add|choose|pick|take|train|split|freeze|call|say|get|put|compare|test|report|start|stop|keep|drop|remove|skip|apply|propose|run|show|do)\b(?=[^.?!]*\?)/g, "Why do $1 $2", "直接問句要加 do"],  // i18n-ok
    [/(?<=^|[.!?]\s+)Why (?:they|it|we|the authors) (?!(?:use|need|want|add|choose|pick|take|train|split|freeze|call|say|get|put|compare|test|report|start|stop|keep|drop|remove|skip|apply|propose|run|show|do)\b)[^.?!]*\?/g, "", "直接問句的動詞要放在主詞前面，例如 Why is it …"],  // i18n-ok
    [/\b([Aa])n ((?!(?:ms|fm|ml|nl|rn|ls|sv|ss|ff|ng|mr|nm|lr|rl|vl|lm|xg|sg)[a-z]*\b)(?=[a-z]*[aeiouy])[bcdfgjklmnpqrstvwxyz][a-z]+)\b/g, "$1 $2", "後面是子音，用 a"],  // i18n-ok
    [/\b([Aa]) ((?!(?:one|once|is|are|as|and|or|on|if|at|of|it|also|eu[a-z]*|ewe)\b(?!-))(?!(?:one|once|eu[a-z]*)-)[aeio][a-z]+)\b/g, "$1n $2", "後面是母音，用 an"],  // i18n-ok
    [/\b(?!(?:very|really|much|far|so|long|many|had|that|is)\b)([a-z]+) \1\b/gi, "$1", "同一個字寫了兩次"],  // i18n-ok
  ];
  /* text：沒有朗讀標記的一句話。回 [{at, len, was, to（空的＝只提醒）, why}] */
  PR.talkLint = function (text) {
    const s = String(text || ""), out = [];
    for (const [re, to, why] of RULES) {
      re.lastIndex = 0;
      for (let m; (m = re.exec(s));) {
        let now = typeof to === "function" ? to(m) : to.replace(/\$(\d)/g, (_, k) => m[k] || "");  // 後面看的那幾個字不在 m[0] 裡：自己填，不能再比對一次
        if (now && /^[A-Z]/.test(m[0]) && /^[a-z]/.test(now)) now = now[0].toUpperCase() + now.slice(1);
        if (now !== m[0]) out.push({ at: m.index, len: m[0].length, was: m[0], to: now, why });
        if (!m[0].length) re.lastIndex++;
      }
    }
    for (const x of s.split(/(?<=[.!?])\s+/)) { const n = x.trim().split(/\s+/).length; if (n > 24) out.push({ at: s.indexOf(x), len: x.length, was: x, to: "", why: "long", n }); }
    return out.sort((a, b) => a.at - b.at);
  };
})(window.PR = window.PR || {});
