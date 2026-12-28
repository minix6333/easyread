/* 行内标记：$TeX$ / \(TeX\)、**粗体**、*斜体*、`代码`、[n] 引用，以及“公式 (1) / 表 2 / 第 2.2 节 / 附录 A”这类交叉引用。
   译文、讨论、笔记都用同一套，用户编辑时看到的就是这套原始标记。
   筆記另外還認：# 標題（一到三個 # 字級不同）、~~刪除線~~、[文字](網址)、- [ ] 待辦，
   以及貼進筆記的圖片 ![](clips/…)（只認這份文件 clips/ 底下的圖，不會去載外面的網址）。 */
(function (PR) {
  "use strict";
  // 先识别代码和完整公式，避免分段、Markdown 和表格的 | 拆坏 TeX。
  const TOKENS = /(?<!\\)(`+)([\s\S]*?)\1|(?<!\\)\$\$([\s\S]+?)(?<!\\)\$\$|(?<![\\$])\$(?!\$)((?:\\\$|[^$])+?)(?<!\\)\$(?!\$)|(?<!\\)\\\[([\s\S]+?)(?<!\\)\\\]|(?<!\\)\\\(([\s\S]+?)(?<!\\)\\\)/g;  // i18n-ok regex, not UI text
  const mathCache = new Map();

  function tokens(text, blocks) {
    let prefix = "\uE000";
    while (text.includes(prefix)) prefix += "\uE000";
    const values = [];
    const masked = text.replace(TOKENS, (raw, ticks, code, dollarBlock, dollarInline, bracketBlock, parenInline) => {
      const display = ticks ? ticks.length >= 3 && code.includes("\n") : dollarBlock != null || bracketBlock != null;
      const body = ticks ? (display ? code.replace(/^[\w+-]*\r?\n/, "") : code) : dollarBlock ?? dollarInline ?? bracketBlock ?? parenInline;
      const lang = ticks && display ? ((/^([\w+-]*)\r?\n/.exec(code) || [])[1] || "").toLowerCase() : "";
      values.push({ raw, text: body, code: !!ticks, display, lang });
      return prefix + (values.length - 1) + (blocks && display ? "B" : "I") + "\uE001";
    });
    return { text: masked, values, inline: new RegExp(prefix + "(\\d+)I\uE001", "g"), blocks: new RegExp(prefix + "(\\d+)B\uE001", "g") };
  }

  // 語言標成 flow（或 mermaid 的 flowchart）的程式碼區塊畫成圖，見 flow.js；別的圖種照程式碼顯示
  const FLOW_LANG = /^(flow|flowchart|mermaid|graph)$/, NOT_FLOW = /^\s*(sequenceDiagram|classDiagram|stateDiagram|erDiagram|gantt|pie|mindmap|timeline|journey|gitGraph)/;
  // 語言標成 viz 的是示意圖（一小段受限的 HTML，viz.js 過濾後畫成卡片）；模型偶爾會標成 html，開頭是 viz 外框的也算（\x22 是雙引號，寫成字面會干擾 i18n 檢查）
  const isViz = (t) => t.lang === "viz" || (t.lang === "html" && /^\s*<div class=\x22viz\x22/.test(t.text));
  /* 語言標成 pic 的是「網路上的圖」：模型只寫要哪個維基條目的圖、圖上要看什麼、圖說；圖由 webimg.js 去找（只到維基百科／維基共享資源），
     找到才顯示，找不到整塊不出現。幾行「名稱：內容」，中英文的名稱都認；沒寫名稱的第一行當條目、其餘當圖說。 */
  const PIC_LANG = /^(pic|picture|image|img)$/i;
  const PIC_KEYS = [["article", /^(條目|条目|維基|维基|article|wiki(?:pedia)?)\s*[:：]\s*/i], ["file", /^(檔名|檔案|档名|文件|檔|file)\s*[:：]\s*/i],
    ["q", /^(找|看|重點|重点|關鍵詞|关键词|關鍵字|q|query|search|find|keywords?)\s*[:：]\s*/i], ["cap", /^(說明|说明|圖說|图说|怎麼看|cap(?:tion)?|note)\s*[:：]\s*/i]];
  PR.picParse = function (src) {
    const out = { article: "", file: "", q: "", cap: "" };
    let last = "";
    for (const raw of String(src || "").split("\n")) {
      const line = raw.trim();
      if (!line) continue;
      const hit = PIC_KEYS.find(([, re]) => re.test(line));
      if (hit) { last = hit[0]; out[last] = (out[last] ? out[last] + " " : "") + line.replace(hit[1], "").trim(); }
      else if (last === "cap" || (!last && out.article)) { last = "cap"; out.cap += (out.cap && /[A-Za-z0-9,.;:)]$/.test(out.cap) ? " " : "") + line; }  // 圖說可以寫好幾行（中文接中文不加空格）
      else if (!last) out.article = line;
      else out[last] += " " + line;
    }
    for (const k of ["article", "file", "q"]) out[k] = out[k].replace(/^[\x60"'「『\[]+|[\x60"'」』\]]+$/g, "").trim().slice(0, 200);
    return out;
  };
  function picHtml(src) {
    const p = PR.picParse(src);
    if (!p.article && !p.file && !p.q) return "";
    const got = PR.picCached ? PR.picCached(p) : null;  // 這張問過了：直接排進來（串流時整段會重排很多次，每次重放會一直閃）
    return '<figure class="md-pic' + (got ? " ready" : "") + '" data-article="' + PR.esc(p.article) + '" data-file="' + PR.esc(p.file) + '" data-q="' + PR.esc(p.q) + '"' +
      (got ? ' data-asked="1" data-i="' + got.i + '"' : "") + '><div class="pic-slot">' + (got ? got.slot : "") + "</div>" +
      (p.cap ? "<figcaption>" + PR.md(p.cap, { cite: false, xref: false }) + "</figcaption>" : "") + (got ? '<div class="pic-src">' + got.src + "</div>" : "") + "</figure>";
  }

  function tokenHtml(t, block) {
    if (t.code && t.display && PR.vizHtml && isViz(t)) return '<div class="md-viz">' + PR.vizHtml(t.text) + "</div>";
    if (t.code && t.display && PIC_LANG.test(t.lang || "")) return picHtml(t.text);
    if (t.code && t.display && FLOW_LANG.test(t.lang || "") && !NOT_FLOW.test(t.text)) {
      return '<div class="md-flow" data-flow="' + PR.esc(t.text) + '">' + (PR.flowCached ? PR.flowCached(t.text) : "") + "</div>";  // 畫過的直接放進來（串流時整段會重排很多次）
    }
    if (t.code) return (t.display ? "<pre><code>" : "<code>") + PR.esc(t.text) + (t.display ? "</code></pre>" : "</code>");
    const html = PR.tex(t.display ? t.text.trim() : t.text, t.display);
    return block ? '<div class="eq">' + html + "</div>" : html;
  }

  function restore(s, saved, raw) {
    return s.replace(saved.inline, (m, i) => raw ? saved.values[i].raw : tokenHtml(saved.values[i], false));
  }

  PR.tex = function (tex, display) {
    const key = (display ? "D" : "I") + tex;
    if (mathCache.has(key)) return mathCache.get(key);
    let html;
    try {
      html = katex.renderToString(tex, { displayMode: !!display, throwOnError: false, strict: "ignore", trust: false });
    } catch (e) {
      html = '<code title="' + PR.t("公式渲染失败") + '">' + PR.esc(tex) + "</code>";
    }
    mathCache.set(key, html);
    return html;
  };

  function citeLinks(s) {
    return s.replace(/\[(\d+(?:\s*[,，–-]\s*\d+)*)\]/g, (m, inner) => {
      const parts = inner.split(/(\s*[,，–-]\s*)/);
      const linked = parts.map((p) => (/^\d+$/.test(p) && PR.refById && PR.refById[p])
        ? '<a class="cite" data-ref="' + p + '">' + p + "</a>" : p).join("");
      return "[" + linked + "]";
    });
  }

  function xref(kind, key, label) {
    const ix = PR.xindex && PR.xindex[kind];
    if (!ix || !ix[key]) return label;
    return '<a class="xref" data-kind="' + kind + '" data-key="' + PR.esc(key) + '">' + label + "</a>";
  }

  function xrefLinks(s) {
    // 公式 (9) 和 (10)：把这一串里每个编号都链上
    // 簡體、繁體譯文都要認得：图／圖、节／節、附录／附錄、与／與
    s = s.replace(/公式\s*[（(]\d+[）)](?:\s*(?:和|与|與|及|、|或|,|，)\s*[（(]\d+[）)])*/g,
      (m) => m.replace(/[（(](\d+)[）)]/g, (mm, n) => xref("eq", n, mm)));
    s = s.replace(/公式\s*(\d+)(?![\d.）)])/g, (m, n) => xref("eq", n, m));
    s = s.replace(/表\s*(\d+)/g, (m, n) => xref("tab", n, m));
    s = s.replace(/[图圖]\s*(\d+)/g, (m, n) => xref("fig", n, m));
    s = s.replace(/第\s*(\d+(?:\.\d+)*)\s*[节節]/g, (m, n) => xref("sec", n, m));
    s = s.replace(/附[录錄]\s*([A-Z])(?![a-zA-Z])/g, (m, n) => xref("sec", n, m));
    // 英文原文里的
    s = s.replace(/\b(Equations?)\s+(\d+)(?:\s+(and)\s+(\d+))?/g, (m, w, a, and, b) =>
      w + " " + xref("eq", a, a) + (b ? " " + and + " " + xref("eq", b, b) : ""));
    s = s.replace(/\bTable\s+(\d+)/g, (m, n) => xref("tab", n, m));
    s = s.replace(/\bFigure\s+(\d+)/g, (m, n) => xref("fig", n, m));
    s = s.replace(/\bSection\s+(\d+(?:\.\d+)*)/g, (m, n) => xref("sec", n, m));
    s = s.replace(/\bAppendix\s+([A-Z])\b/g, (m, n) => xref("sec", n, m));
    return s;
  }

  /* AI 回答里偶尔会带出段落编号 [p4-5]、[eq7]，换成读者看得懂的“式 7”“第 4 页” */
  function blockLabel(s) {
    return s.replace(/\[([a-z]+\d*(?:-[\w-]+)?)\]/g, (m, id) => {
      const b = PR.blockById && PR.blockById[id];
      if (!b) return m;
      const label = b.type === "math" && b.tag ? PR.t("（式 {tag}）", { tag: b.tag }) : b.page ? PR.t("（第 {page} 页）", { page: b.page }) : "";
      if (!label) return m;
      // 知道是哪一段：做成可以點的，點了翻到那一頁、把那一段框出來（reader/main.js 接 a.pgref）
      const page = ((PR.state && PR.state.layout && PR.state.layout[id]) || {}).page || b.page;
      return page ? '<a class="pgref" data-page="' + page + '" data-anchor="' + id + '">' + label + "</a>" : label;
    });
  }
  /* AI 的回答、自己寫的筆記裡的「第 12 頁」「p. 12」「Page 12」：這份文件真的有那一頁，就變成可以點的（閱讀頁裡才有文件）。
     標籤、連結、程式碼裡面的不動（切開來只處理純文字的那幾段） */
  function pageRefs(s) {
    const pages = PR.state && PR.state.paper && PR.state.paper.meta && PR.state.paper.meta.pages;
    const n = pages ? pages.length : 0;
    if (!n || !/[頁页]|\bp(?:age|\.)/i.test(s)) return s;
    const link = (m, p) => (+p >= 1 && +p <= n ? '<a class="pgref" data-page="' + +p + '">' + m + "</a>" : m);
    return s.split(/(<a\b[\s\S]*?<\/a>|<code\b[\s\S]*?<\/code>|<[^>]+>)/).map((part, i) => (i % 2 ? part :
      part.replace(/第\s?(\d{1,4})\s?[頁页]/g, link).replace(/\b[Pp]age\s(\d{1,4})\b/g, link).replace(/\b[Pp]\.\s?(\d{1,4})\b/g, link))).join("");
  }

  // 跳脫的字（筆記編輯器存的 \*、\$、\~~、\#…）：排的時候就是那個字本身，不當成記號
  const ESC = /\\([\\*\x60$~+=\[\]#>\-.!|_(){}])/g;  // i18n-ok regex
  function inline(text, opts) {
    const lit = [];
    let s = blockLabel(PR.esc(text.replace(ESC, (m, c) => { lit.push(c); return "\uE004" + (lit.length - 1) + "\uE005"; })));  // 用 E004／E005：E002 是表格裡跳脫的 |
    // 貼進筆記的圖片：只認 clips/ 底下的檔名；方括號裡用 | 分開的是圖說、寬度（50%）、裁切…（common/note-image.js 的寫法，這裡只認寬度、裁切、轉幾度）
    s = s.replace(/!\[([^\]\n]*)\]\((clips\/[\w.\-]+)\)/g, (m, alt, src) => {
      const url = PR.imageUrl ? PR.imageUrl(src) : src;
      if (!url) return "";
      if (/\.(webm|mp3|m4a|wav)$/i.test(src)) return '<audio class="md-audio" controls preload="none" src="' + url + '"></audio>';
      const parts = alt.split("|").map((x) => x.trim()), w = parts.find((x) => /^\d{1,3}(\.\d+)?%$/.test(x)), c = parts.map((x) => /^crop=([\d.]+),([\d.]+),([\d.]+),([\d.]+)$/.exec(x)).find(Boolean), r = parts.map((x) => /^rot=(90|180|270)$/.exec(x)).find(Boolean);
      const st = (w ? "width:" + w + ";" : "") + (c ? "object-view-box:inset(" + [+c[2], 1 - c[1] - c[3], 1 - c[2] - c[4], +c[1]].map((v) => (v * 100).toFixed(2) + "%").join(" ") + ");" : "") + (r ? "rotate:" + r[1] + "deg;" : "");
      return '<img class="md-img" src="' + url + '" data-src="' + src + '" alt=""' + (st ? ' style="' + st.replace(/;$/, "") + '"' : "") + ' loading="lazy">';
    });
    // 文件的一頁、另一份筆記的卡片：別的地方（摘要、AI 的預覽）只留一個連結
    s = s.replace(/!\[([^\]\n|]*)[^\]\n]*\]\((\/(?:read|note)\/[\w\-]+(?:[?#][^\s)]*)?)\)/g, (m, cap, href) => '<a href="' + href + '" class="doclink">' + (cap.trim() || PR.t("文件")) + "</a>");
    // 有顏色的字：[字]{.red}、[字]{.bg-red}（richtext.js 存的）；裡面可以再包一層
    for (let k = 0; k < 2; k++) s = s.replace(/\[([^\[\]\n]+)\]\{\.(bg-)?(red|orange|yellow|green|teal|blue|purple|pink|gray)\}/g, (m, body, bg, c) => '<span class="' + (bg ? "bg-" : "tc-") + c + '">' + body + "</span>");
    s = s.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    // 連到這個文獻庫裡的另一份文件、筆記（/read/<id>、/note/<id>，後面可以帶 #page=12 這種位置）：
    // 摘錄的「出處」就是這種。在外殼裡點了開成分頁、跳到那一頁（frame-bridge.js 接手），不開新視窗
    s = s.replace(/\[([^\]\n]+)\]\((\/(?:read|note)\/[\w\-]+(?:[?#][^\s)]*)?)\)/g, '<a href="$2" class="doclink">$1</a>');
    s = s.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
    // _斜體_（筆記編輯器在斜體貼著粗體時這樣存）：前面不能是英文字母數字、斜線、引號、等號（網址、屬性裡的 _ 不算）
    s = s.replace(/(^|[^A-Za-z0-9_\/\\="'])_([^_\n]+?)_(?![A-Za-z0-9_])/g, "$1<em>$2</em>");
    s = s.replace(/~~([^~\n]+)~~/g, "<del>$1</del>");
    s = s.replace(/\+\+([^+\n]+)\+\+/g, "<u>$1</u>");                 // 底線（Craft 的 ⌘U）
    s = s.replace(/==([^=\n]+)==/g, '<mark class="md-hl">$1</mark>');  // 螢光（Craft 的 ==…== ／ ⌘⇧B）
    // 筆記的 #標籤（只有筆記頁、主頁打開 PR.tagLinks）：前面是空白、標點或行首，至少有一個不是數字的字
    if (PR.tagLinks) s = s.replace(/(^|[\s（(，、。；：>])#([^\s#，。、；：！？（）()\[\]{}<>*\x60~|\\&"'\uE000-\uF8FF]{1,30})/g, (m, pre, tag) => (/[^\d_\-./]/.test(tag) ? pre + '<a class="tagref" data-tag="' + tag + '">#' + tag + "</a>" : m));  // i18n-ok regex
    // 期限：@2026-12-31 → 今天、明天、還有幾天（過期的紅色）
    if (PR.tagLinks) s = s.replace(/(^|[\s（(，、。；：>])@(20\d\d-\d\d-\d\d)(?!\d)/g, (m, pre, d) => pre + PR.dueHtml(d));
    if (opts.cite !== false) s = citeLinks(s);
    if (opts.xref !== false) s = xrefLinks(s);
    return pageRefs(s).replace(/\n/g, "<br>").replace(/\uE004(\d+)\uE005/g, (m, i) => PR.esc(lit[+i]));
  }

  PR.dueHtml = function (d) {
    const a = new Date(d + "T00:00"), n = new Date(), k = Math.round((a - new Date(n.getFullYear(), n.getMonth(), n.getDate())) / 864e5), md = a.getMonth() + 1 + "/" + a.getDate();
    if (isNaN(k)) return "@" + d;
    const s = k === 0 ? PR.t("今天") : k === 1 ? PR.t("明天") : k === -1 ? PR.t("昨天") : k > 1 && k < 7 ? md + " · " + PR.t("{n} 天後", { n: k }) : k < 0 ? md + " · " + PR.t("過了 {n} 天", { n: -k }) : (a.getFullYear() === n.getFullYear() ? "" : a.getFullYear() + "/") + md;
    return '<time class="due' + (k < 0 ? " late" : k === 0 ? " now" : k < 3 ? " soon" : "") + '" datetime="' + d + '">' + PR.icon("calendar", "sm") + s + "</time>";
  };

  /* 一行/一段文字 -> HTML */
  PR.md = function (text, opts) {
    opts = opts || {};
    text = String(text == null ? "" : text);
    const saved = tokens(text, false);
    return restore(inline(saved.text, opts), saved);
  };

  /* 行间公式先拆出来，再按空行分段；已有回答的 \[...\] 也能显示，不需要改记录。 */
  /* 回答還在流出來、圖的程式碼區塊還沒收尾：先放一個「正在畫圖」的佔位，不要把半截原始碼露出來 */
  function pendingFigure(text) {
    const fences = Array.from(text.matchAll(/^[ \t]*\x60\x60\x60([\w+-]*)[ \t]*$/gm));  // \x60 是反引號
    if (fences.length % 2 === 0) return null;
    const last = fences[fences.length - 1];
    return /^(viz|flow|flowchart|mermaid|graph|pic|picture|image|img)$/i.test(last[1]) ? last.index : null;
  }
  /* ChatGPT 系的模型偶爾留下自己的引用記號（私用區字元包起來的 cite…turn0search0）：頁面上看不懂，拿掉（後端存之前也會拿，見 webtools.clean） */
  const CITE = new RegExp(String.fromCharCode(0xe200) + "[^" + String.fromCharCode(0xe201) + "]{0,200}" + String.fromCharCode(0xe201) + "|\u3010\\d+\u2020[^\u3011]{0,80}\u3011", "g");
  /* 上網查到的網頁（回答底下一排）：網域＋標題，點了用系統瀏覽器開（桌面版的 setWindowOpenHandler）。不去拿網站的小圖示——不想每看一則回答就連到那些網站。
     多的收在「還有 n 個」裡；live：還在寫的回答（一個個加進來，不收） */
  PR.sourceChip = (x) => '<a class="src" href="' + PR.esc(x.url) + '" target="_blank" rel="noopener" title="' + PR.esc((x.title && x.title !== x.domain ? x.title + "\n" : "") + x.url) + '">' +
    "<b>" + PR.esc(x.domain || "") + "</b>" + (x.title && x.title !== x.domain ? "<span>" + PR.esc(x.title) + "</span>" : "") + "</a>";
  PR.sourcesHtml = function (list, opts) {
    const items = (list || []).filter((x) => x && /^https?:\/\//.test(x.url || ""));
    if (!items.length) return "";
    const one = PR.sourceChip;
    const SHOW = opts && opts.live ? 99 : 4;
    return '<div class="cm-sources' + (opts && opts.live ? " live" : "") + '">' + '<span class="src-h">' + PR.icon("globe", "sm") + PR.t("參考了 {n} 個網頁", { n: items.length }) + "</span>" +
      items.slice(0, SHOW).map(one).join("") + (items.length > SHOW ? '<details class="src-more"><summary>' + PR.t("還有 {n} 個", { n: items.length - SHOW }) + "</summary>" + items.slice(SHOW).map(one).join("") + "</details>" : "") + "</div>";
  };
  PR.mdBlocks = function (text, opts) {
    text = String(text || "").replace(CITE, "").replace(/^(?:<!--\s*(?:page|table):.*-->|:::\s*(?:cols|next|end)\b.*|\[\[(?:toc|progress)\]\])[ \t]*$/gm, "").trim();  // 筆記編輯器自己的記號（分頁、欄位…）別的地方不顯示
    const cut = pendingFigure(text);
    if (cut != null) {
      // 佔位只在回答還在流的時候放（呼叫的地方傳 { live: true }）。已經結束的回答——畫到一半被停止、模型忘了收尾——
      // 把區塊補上收尾照畫（畫不出來會顯示原始碼）；以前不分，這種回答會永遠停在「正在畫圖…」
      if (opts && opts.live) return PR.mdBlocks(text.slice(0, cut), opts) + '<div class="md-drawing"><span class="spin"></span>' + PR.t("正在畫圖…") + "</div>";
      const tail = /\n+([（(][^\n（）()]{1,16}[）)])\s*$/.exec(text.slice(cut));  // 最後那句「（已停止）」不是圖的一部分
      text = text.slice(0, tail ? cut + tail.index : text.length) + "\n\x60\x60\x60" + (tail ? "\n\n" + tail[1] : "");
    }
    const saved = tokens(text, true);
    const html = saved.text.split(saved.blocks).map((part, i) => i % 2 ? tokenHtml(saved.values[part], true) :
      part.split(/\n\s*\n/).map((p) => para(p, opts)).join("")).join("");
    return restore(html, saved);
  };

  function isTableDelimiter(line) {
    const trimmed = (line || "").trim();
    if (!trimmed.includes("-") || !trimmed.includes("|")) return false;
    let parts = trimmed.split("|");
    if (trimmed.startsWith("|")) parts.shift();
    if (trimmed.endsWith("|")) parts.pop();
    if (parts.length === 0) return false;
    return parts.every((p) => /^\s*:?-+:?\s*$/.test(p));
  }

  function splitTableRow(line) {
    let s = (line || "").trim();
    const saved = tokens(s, false);
    s = saved.text;
    s = s.replace(/\\\|/g, "\uE002");
    if (s.startsWith("|")) s = s.slice(1);
    if (s.endsWith("|")) s = s.slice(0, -1);
    return s.split("|").map((cell) => {
      let c = cell.trim();
      c = c.replace(/\uE002/g, "|");
      return restore(c, saved, true);
    });
  }

  function parseAlign(delimLine) {
    return splitTableRow(delimLine).map((col) => {
      const c = col.trim();
      const left = c.startsWith(":");
      const right = c.endsWith(":");
      if (left && right) return "center";
      if (right) return "right";
      if (left) return "left";
      return "";
    });
  }

  function tableHtml(headerLine, delimLine, dataLines, opts) {
    const align = parseAlign(delimLine);
    const getStyle = (i) => (align[i] ? ' style="text-align:' + align[i] + '"' : "");
    const headCells = splitTableRow(headerLine);
    const head = "<tr>" + headCells.map((c, i) => "<th" + getStyle(i) + ">" + PR.md(c, opts) + "</th>").join("") + "</tr>";
    const colCount = headCells.length;
    const rows = dataLines.map((rowLine) => {
      const cells = splitTableRow(rowLine);
      while (cells.length < colCount) cells.push("");
      return "<tr>" + cells.slice(0, colCount).map((c, i) => "<td" + getStyle(i) + ">" + PR.md(c, opts) + "</td>").join("") + "</tr>";
    }).join("");
    return '<div class="tbl-wrap"><table class="tbl"><thead>' + head + "</thead><tbody>" + rows + "</tbody></table></div>";
  }

  function para(p, opts) {
    p = p.trim();
    if (!p) return "";

    // 1. 表格（Markdown GFM 表格：表头 + 分隔行 + 数据行）
    const lines = p.split("\n");
    const dIdx = lines.findIndex((l, idx) => idx >= 1 && isTableDelimiter(l) && lines[idx - 1].includes("|"));
    if (dIdx >= 1) {
      const before = lines.slice(0, dIdx - 1);
      const headerLine = lines[dIdx - 1];
      const delimLine = lines[dIdx];
      let endIdx = dIdx + 1;
      while (endIdx < lines.length && lines[endIdx].includes("|") && lines[endIdx].trim()) {
        endIdx++;
      }
      const dataLines = lines.slice(dIdx + 1, endIdx);
      const after = lines.slice(endIdx);
      return (before.length ? para(before.join("\n"), opts) : "") +
        tableHtml(headerLine, delimLine, dataLines, opts) +
        (after.length ? para(after.join("\n"), opts) : "");
    }

    // 2. 引用块（> 开头）
    const qIdx = lines.findIndex((l) => /^\s*>/.test(l));
    if (qIdx >= 0) {
      let qEnd = qIdx;
      while (qEnd < lines.length && /^\s*>/.test(lines[qEnd])) qEnd++;
      const before = lines.slice(0, qIdx);
      const qText = lines.slice(qIdx, qEnd).map((l) => l.replace(/^\s*>\s?/, "")).join("\n");
      const after = lines.slice(qEnd);
      return (before.length ? para(before.join("\n"), opts) : "") +
        "<blockquote>" + para(qText, opts) + "</blockquote>" +
        (after.length ? para(after.join("\n"), opts) : "");
    }

    // 3. 标题
    const hIdx = lines.findIndex((l) => /^#{1,6}\s+.+$/.test(l));
    if (hIdx >= 0) {
      const h = lines[hIdx].replace(/^#{1,6}\s+/, "");
      const level = Math.min(3, lines[hIdx].match(/^#+/)[0].length);  // 字級：# 最大，### 和內文一樣大只加粗
      return (hIdx ? para(lines.slice(0, hIdx).join("\n"), opts) : "") +
        '<p class="md-h" data-l="' + level + '">' + PR.md(h, opts) + "</p>" +
        (hIdx + 1 < lines.length ? para(lines.slice(hIdx + 1).join("\n"), opts) : "");
    }

    // 4. 列表：从某行起每行都以 “- ”“* ”或“1. ”开头（AI 的回答常用“引子：\n- …\n- …”）
    const isItem = (l) => /^\s*([-*•]|\d+[.、)])\s+/.test(l);
    const k = lines.findIndex(isItem);
    if (k >= 0 && lines.slice(k).every(isItem)) {
      const ordered = /^\s*\d/.test(lines[k]);
      const start = ordered ? lines[k].match(/^\s*(\d+)/)[1] : "";
      return (k ? "<p>" + PR.md(lines.slice(0, k).join("\n"), opts) + "</p>" : "") + (ordered ? '<ol' + (start === "1" ? "" : ' start="' + start + '"') + '>' : "<ul>") +
        lines.slice(k).map((l) => {
          const item = l.replace(/^\s*([-*•]|\d+[.、)])\s+/, "");
          const todo = item.match(/^\[([ xX])\]\s+/);  // - [ ] 待辦、- [x] 做完了
          return todo ? '<li class="todo' + (todo[1] === " " ? "" : " done") + '"><i></i>' + PR.md(item.slice(todo[0].length), opts) + "</li>" : "<li>" + PR.md(item, opts) + "</li>";
        }).join("") + (ordered ? "</ol>" : "</ul>");
    }

    return "<p>" + PR.md(p, opts) + "</p>";
  }

  /* 去掉标记的纯文字，给目录、列表摘要用 */
  PR.plain = (text) => {
    const saved = tokens(String(text || ""), false);
    return saved.text.replace(saved.inline, (m, i) => saved.values[i].text).replace(/!\[[^\]\n]*\]\((?:clips\/[\w.\-]+|\/(?:read|note)\/[^\s)]+)\)/g, "").replace(/\]\{\.(?:bg-)?[a-z]+\}/g, "").replace(/^(?:<!--.*-->|:::.*|\[\[\w+\]\])$/gm, "").replace(/\*\*|`/g, "");
  };
})(window.PR);
