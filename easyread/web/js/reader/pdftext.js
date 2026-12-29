/* PDF 文字層：用抽取的字元座標（extract/page-NNN.chars.json）在原頁圖上鋪一層透明文字，
   所以可以直接在 PDF 上選字、畫線、寫筆記、問 AI，不依賴譯文。
   一行一個 span，整層排在固定的座標裡（寬 1000），縮放頁面時只改這一層的 transform，裡面的字不重排。
   游標點到哪個字、選到哪裡由 pdfpick.js 照字元框算；這一層給瀏覽器的選取、複製、查字典用，選取時再從 span 算回字元編號。
   一條 PDF 筆記存：page、range [起, 訖)、quote、rects [[x0,y0,x1,y1]…]（按頁寬高歸一化）、anchor（落在哪一段，可能沒有）。 */
(function (PR) {
  "use strict";
  const S = PR.state;
  const cache = {};   // 頁碼 → Promise<chars>
  const built = {};   // 頁碼 → { chars, segs }（已鋪好文字層的頁）
  const pad = (n) => String(n).padStart(3, "0");

  PR.charsFor = function (n) {
    if (cache[n]) return cache[n];
    let p;
    if (PR.store.mode === "server") p = fetch("/p/" + PR.pid + "/extract/page-" + pad(n) + ".chars.json").then((r) => (r.ok ? r.json() : []));
    else {
      const c = (S.chars || {})[n];
      p = typeof c === "string" ? fetch(c).then((r) => (r.ok ? r.json() : [])) : Promise.resolve(Array.isArray(c) ? c : []);
    }
    cache[n] = p.catch(() => []);
    return cache[n];
  };

  /* 把字元串成行：垂直範圍和這一行有相當重疊（上下標也算同一行）、x 接著前一個字就是同一行；
     往回跳（新的一行）或跳太遠（表格的另一欄）就另起一段。
     很多 PDF 抽出來的字元裡沒有空格（字和字之間只是留了距離）：字距明顯比字寬大就補一個空格（items 裡記 -1） */
  function segment(chars) {
    const segs = [];
    let cur = null, last = null, mark = false;
    chars.forEach((c, i) => {
      const [ch, x0, y0, x1, y1] = c;
      if (!(y1 > y0) && /\s/.test(ch)) { mark = true; return; }  // 沒有高度的空格：PDF 在這裡標了字距
      if (!(y1 > y0) || !(x1 >= x0) || (x1 === x0 && !/\s/.test(ch))) return;
      const h = y1 - y0, mid = (y0 + y1) / 2, w = Math.max(x1 - x0, 0.004);
      const overlap = cur ? Math.min(y1, cur.y1) - Math.max(y0, cur.y0) : 0;
      if (cur && overlap >= 0.4 * Math.min(h, cur.h) && x0 >= cur.x1 - w * 1.5 && x0 <= cur.x1 + w * 3) {
        const gap = x0 - last[3], lw = Math.max(last[3] - last[1], w), cjk = (/[㐀-鿿]/.test(ch) ? 1 : 0) + (/[㐀-鿿]/.test(last[0]) ? 1 : 0);
        if (!/\s/.test(ch) && !/\s/.test(last[0]) && (mark ? gap > lw * [0.06, 0.12, 0.8][cjk] : !cjk && gap > lw * 0.28)) cur.items.push(-1);
        cur.items.push(i);
        cur.x1 = Math.max(cur.x1, x1); cur.y0 = Math.min(cur.y0, y0); cur.y1 = Math.max(cur.y1, y1);
        cur.h = cur.y1 - cur.y0; cur.mid = (cur.y0 + cur.y1) / 2;
      } else {
        // 直排的字（arXiv 側邊那條轉了 90 度的浮水印）：字框一個疊一個、上下緊貼。記下來，等下整串拿掉
        const stacked = !!last && Math.min(x1, last[3]) - Math.max(x0, last[1]) >= 0.6 * Math.min(x1 - x0, last[3] - last[1]) &&
          Math.max(y0 - last[4], last[2] - y1) < 0.15 * Math.max(h, last[4] - last[2]);
        cur = { items: [i], x0, y0, x1, y1, h, mid, stacked };
        segs.push(cur);
      }
      last = c; mark = false;
    });
    // 連續 4 個以上「只有一個字、又疊在前一個字上」的段：是直排文字，不放進文字層（不然橫向選字時會夾到它們）
    const out = [];
    for (let k = 0; k < segs.length;) {
      let j = k + 1;
      while (j < segs.length && segs[j].stacked && segs[j].items.length === 1 && segs[j - 1].items.length === 1) j++;
      if (j - k >= 4) { k = j; continue; }
      out.push(segs[k]);
      k++;
    }
    return out;
  }
  const textOf = (seg, chars) => seg.items.map((i) => (i < 0 ? " " : chars[i][0])).join("");

  /* 排成閱讀順序：雙欄頁先左欄再右欄，橫跨兩欄的行（標題、題注）把上下分成兩「帶」；單欄頁直接由上而下 */
  function order(segs) {
    const narrow = (s) => s.x1 - s.x0 < 0.5;
    const twoCol = segs.filter((s) => narrow(s) && s.x1 <= 0.52).length >= 8 && segs.filter((s) => narrow(s) && s.x0 >= 0.48).length >= 8;
    const col = (s) => (!twoCol ? 0 : s.x0 < 0.45 && s.x1 > 0.55 ? -1 : (s.x0 + s.x1) / 2 < 0.5 ? 0 : 1);
    const byY = segs.slice().sort((p, q) => p.y0 - q.y0 || p.x0 - q.x0);
    let band = 0, seenCol = false;
    for (const s of byY) {
      const c = col(s);
      if (c === -1) { if (seenCol) { band++; seenCol = false; } s.key = [band, -1, s.y0, s.x0]; }
      else { seenCol = true; s.key = [band, c, s.y0, s.x0]; }
    }
    return byY.sort((p, q) => p.key[0] - q.key[0] || p.key[1] - q.key[1] || p.key[2] - q.key[2] || p.key[3] - q.key[3]);
  }

  const U = 1000;  // 文字層自己的寬度
  /* 透明文字用哪一種字型：挑字寬比例最像這一頁的（論文多半是 Times 或 LaTeX 的 Computer Modern，投影片是無襯線的）。
     選字不靠它（pdfpick.js 看真正的字框），系統的「查詢」、朗讀游標、鍵盤調選取才對得準 */
  const FONTS = ['"Helvetica Neue", Helvetica, Arial, sans-serif', '"Times New Roman", Times, serif', 'KaTeX_Main, "Times New Roman", serif'];
  /* 字級只用固定的幾階（一階差一成五），剩下的由字距補。每一種字級瀏覽器都要建一套字型（約 80 KB、還要花時間）：
     以前每一行照自己的高度算，一頁就有幾十種，一份文件多吃 40 MB，捲得越多越多 */
  const step = (v) => Math.pow(1.15, Math.round(Math.log(Math.max(4, v)) / Math.log(1.15)));
  const pens = [];
  function measure(text, f) {  // 字級 100 的寬度（字寬和字級成正比，不必每一行換一次字型）
    if (!pens[f]) { const c = document.createElement("canvas").getContext("2d"); c.font = "100px " + FONTS[f]; c.fontKerning = "none"; pens[f] = c; }
    return pens[f].measureText(text).width / 100;
  }
  /* 一行的字距、空白的寬度：字的總寬、空白的總寬各自和字元框一樣（只拉整行的話，中間的字會偏掉好幾格） */
  function fit(s, chars, text, fs, f) {
    let gaps = 0, m = 0;
    s.items.forEach((i, q) => { if (i >= 0 && /\S/.test(chars[i][0])) return; const p = chars[s.items[q - 1]], x = chars[s.items[q + 1]]; if (p && x) { m++; gaps += x[1] - p[3]; } });
    const len = s.items.length, blank = measure(" ", f), ls = len - m > 0 ? ((s.x1 - s.x0 - gaps) * U - (measure(text, f) - m * blank) * fs) / (len - m) : 0;
    return [ls, m ? (gaps * U) / m - blank * fs - ls : 0, m];
  }
  function bestFont(segs, chars, H) {
    const long = segs.filter((s) => s.items.length > 24 && s.items.length < 160), some = long.filter((s, i) => i % Math.max(1, Math.floor(long.length / 6)) === 0).slice(0, 6);
    if (!some.length) return 0;
    let best = 0, low = Infinity;
    FONTS.forEach((_, f) => {
      let err = 0, n = 0;
      for (const s of some) {
        const text = textOf(s, chars), fs = step(s.h * 0.86 * H), [ls, ws] = fit(s, chars, text, fs, f);
        for (let q = 6, gaps = 0; q < s.items.length; q++) { if (/\s/.test(text[q - 1])) gaps++; const i = s.items[q]; if (q % 5 || i < 0) continue; err += Math.abs(measure(text.slice(0, q), f) * fs + ls * q + ws * gaps - (chars[i][1] - s.x0) * U); n++; }
      }
      if (n && err / n < low) { low = err / n; best = f; }
    });
    return best;
  }

  PR.hasTextLayer = (n) => !!built[n];
  /* 這一頁的字元和排好順序的行（搜尋用；不一定鋪過文字層） */
  const segCache = {};
  PR.pageSegs = async function (n) {
    if (built[n]) return built[n];
    if (!segCache[n]) { const chars = await PR.charsFor(n); segCache[n] = { chars, segs: order(segment(chars)) }; }
    return segCache[n];
  };
  /* 這一頁一行一行的字（閱讀順序），每行 {t, x0, y0, x1, y1, h, items}；預覽卡讀目標那一塊的字用 */
  PR.pageLines = async function (n) {
    const { chars, segs } = await PR.pageSegs(n);
    if (!segs.lines) segs.lines = segs.map((s) => ({ t: textOf(s, chars), x0: s.x0, y0: s.y0, x1: s.x1, y1: s.y1, h: s.h, items: s.items }));
    return { chars, lines: segs.lines };
  };
  /* 一格只鋪一頁：剛打開、捲得快的時候好幾頁的字元同時到，一起鋪會在同一格裡把版面排好幾次（量頁寬→插字→下一頁再量），
     那一格就卡五十毫秒。排隊，一格做一頁 */
  let turn = Promise.resolve();
  const nextFrame = () => new Promise((r) => (typeof requestAnimationFrame === "function" ? requestAnimationFrame(() => r()) : r()));
  const inTurn = () => (turn = turn.then(nextFrame));
  PR.buildTextLayer = async function (entry, n) {
    if (built[n] || entry.textPending) return;
    entry.textPending = true;
    const chars = await PR.charsFor(n);
    await inTurn();
    entry.textPending = false;
    if (!entry.node.isConnected || built[n]) return;  // 面板重建過了
    const layer = document.createElement("div");
    layer.className = "pv-text";
    const segs = order(segment(chars));
    built[n] = { chars, segs };
    const aspect = PR.pageAspect(entry.node), H = U * aspect;
    built[n].aspect = aspect;
    layer.style.cssText = "width:" + U + "px;height:" + H.toFixed(1) + "px;transform:scale(" + ((entry.node.clientWidth || 600) / U).toFixed(5) + ")";
    const f = bestFont(segs, chars, H), frag = document.createDocumentFragment();
    if (f) layer.style.fontFamily = FONTS[f];
    segs.forEach((s, k) => {
      const text = textOf(s, chars), span = document.createElement("span"), fs = step(s.h * 0.86 * H), [ls, ws, m] = fit(s, chars, text, fs, f);
      span.textContent = text;
      span.dataset.s = k;
      span.style.cssText = "left:" + (s.x0 * U).toFixed(2) + "px;top:" + (s.y0 * H).toFixed(2) + "px;height:" + (s.h * H).toFixed(2) + "px;font-size:" + fs.toFixed(2) +
        "px;letter-spacing:" + ls.toFixed(3) + "px" + (m ? ";word-spacing:" + ws.toFixed(3) + "px" : "");
      frag.append(span);
    });
    layer.replaceChildren(frag);
    entry.text = layer;
    entry.node.append(layer);
    if (entry.marks) entry.node.append(entry.marks);  // 標記層要在文字層上面
    PR.emit("text-layer", n);
  };
  PR.resetTextLayers = function () { for (const k in built) delete built[k]; };
  PR.pdfData = (n) => built[n] || null;
  PR.pageAspect = (node) => { const [w, h] = ((node && node.style && node.style.aspectRatio) || "612 / 792").split("/").map(Number); return h / w || 1.294; };  // 高是寬的幾倍
  /* 頁面變寬變窄：整層跟著縮放（pdfmode.js 的 ResizeObserver 叫） */
  PR.fitTextLayer = (entry, w) => { if (entry && entry.text && w) entry.text.style.transform = "scale(" + (w / U).toFixed(5) + ")"; };
  /* 離得遠的頁：文字層先拿下來（行和字框的資料留著），捲回來再掛上。幾十頁的字一直掛著，換主題、縮放都要跟著算 */
  PR.parkTextLayers = function (nodes, from, to) {
    const sel = typeof getSelection === "function" ? getSelection() : null, keep = sel && !sel.isCollapsed ? layerOf(sel.anchorNode) : null;
    nodes.forEach((entry, i) => {
      const n = i + 1;
      if (!entry.text) return;
      const near = n >= from && n <= to;
      if (near && !entry.text.isConnected) { PR.fitTextLayer(entry, entry.node.clientWidth); entry.node.insertBefore(entry.text, entry.marks && entry.marks.parentNode === entry.node ? entry.marks : null); }
      else if (!near && entry.text.isConnected && entry.text !== keep) entry.text.remove();
    });
  };

  /* ---------- 選取 → 字元範圍、原話、框 ---------- */
  const layerOf = (node) => { const el = node && (node.nodeType === 1 ? node : node.parentElement); return el && el.closest(".pv-text"); };
  const cps = (span, off) => Array.from(span.textContent.slice(0, off)).length;  // UTF-16 位移 → 第幾個字元

  /* 瀏覽器現在的選取落在哪一頁的哪裡到哪裡：{page, a: [行, 第幾個字的前面], b}；不在 PDF 上、跨了兩頁回 null */
  PR.pdfSelPos = function () {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    const range = sel.getRangeAt(0);
    const la = layerOf(range.startContainer), lb = layerOf(range.endContainer);
    const layer = la || lb;
    if (!layer || (la && lb && la !== lb)) return null;  // 一次只能選一頁
    const page = Number(layer.closest(".pv-page").dataset.n);
    const L = built[page];
    if (!L) return null;
    // 選區碰到的每個 span 都算（從頁面空白處開始拖、拖出文字層的情形也算得到），不只看頭尾兩個容器
    const spans = Array.from(layer.children);
    const hit = spans.map((s, k) => k).filter((k) => range.intersectsNode(spans[k]));
    if (!hit.length) return null;
    const i0 = hit[0], i1 = hit[hit.length - 1];
    const a = spans[i0], b = spans[i1];
    const start = a.contains(range.startContainer) && range.startContainer.nodeType === 3 ? cps(a, range.startOffset) : 0;
    const end = b.contains(range.endContainer) && range.endContainer.nodeType === 3 ? cps(b, range.endOffset) : L.segs[i1].items.length;
    return { page, a: [i0, start], b: [i1, end] };
  };
  /* 從 a 到 b 的字：{quote 接順的文字, rects 一行一個框, range [起, 訖) 字元編號}；沒有字回 null */
  PR.pdfQuote = function (L, a, b) {
    const parts = [], picked = [];
    for (let k = a[0]; k <= b[0]; k++) {
      const seg = L.segs[k], items = seg.items.slice(k === a[0] ? a[1] : 0, k === b[0] ? b[1] : seg.items.length), idx = items.filter((i) => i >= 0);
      if (!idx.length) continue;
      parts.push(items.map((i) => (i < 0 ? " " : L.chars[i][0])).join(""));
      picked.push(...idx);
    }
    const quote = joinLines(parts), rects = picked.length ? PR.pdfPick.rectsOf(L, a, b) : [];
    return quote && rects.length ? { quote, rects, range: [picked[0], picked[picked.length - 1] + 1] } : null;
  };
  PR.pdfSelection = function () {
    const r = PR.pdfSelPos(), L = r && built[r.page], q = L && PR.pdfQuote(L, r.a, r.b);
    if (!q) return null;
    const first = q.rects[0], anchor = PR.blockAt ? PR.blockAt((first[0] + first[2]) / 2, (first[1] + first[3]) / 2, r.page) : null;
    return { side: "pdf", page: r.page, range: q.range, quote: q.quote, rects: q.rects, anchor: anchor || null, rect: PR.pdfRect(r.page, q.rects) };
  };
  /* 頁上的框 → 畫面上包住它們的那一塊（工具列擺在哪裡用）：捲出去的部分不算 */
  PR.pdfRect = function (page, rects) {
    const entry = PR.pageNodes()[page - 1], r = entry.node.getBoundingClientRect(), sc = PR.$(".pv-scroll").getBoundingClientRect();
    const box = rects.reduce((o, [x0, y0, x1, y1]) => [Math.min(o[0], x0), Math.min(o[1], y0), Math.max(o[2], x1), Math.max(o[3], y1)], [2, 2, -1, -1]);
    const left = Math.max(sc.left, r.left + box[0] * r.width), right = Math.min(sc.right, r.left + box[2] * r.width), top = Math.max(sc.top, r.top + box[1] * r.height), bottom = Math.min(sc.bottom, r.top + box[3] * r.height);
    return { left, top, right, bottom, width: Math.max(0, right - left), height: Math.max(0, bottom - top), x: left, y: top };
  };
  /* 行尾連字號的字接回去：是斷字（文件裡別的地方有連在一起的寫法）就拿掉連字號，本來就有的、分不出來的留著（fine-\ntuning → fine-tuning）。
     其餘行之間補空格；中文之間不補 */
  function joinLines(parts) {
    let out = "";
    parts.forEach((p, i) => {
      p = p.replace(/\s+$/, "");
      if (!i) { out = p; return; }
      const q = p.replace(/^\s+/, "");
      if (/[\u0002\u00ad]$/.test(out)) out = out.slice(0, -1) + q;  // PDF 自己標的行尾斷字（posttrain␂ing）：直接接回去
      else if (/[A-Za-z]-$/.test(out) && /^[a-z]/.test(q)) out = (PR.pdfPick && PR.pdfPick.split(/([A-Za-z\u00c0-\u024f]+)-$/.exec(out)[1], /^[a-z\u00df-\u024f]+/.exec(q)[0]) ? out.slice(0, -1) : out) + q;
      else out += (/[㐀-鿿]$/.test(out) || /^[㐀-鿿]/.test(q) ? "" : " ") + q;
    });
    return out.replace(/[\u0000-\u0008\u000b-\u001f\u00ad]/g, "").replace(/\s+/g, " ").trim();
  }
  PR.pdfQuoteOf = (n) => (built[n] ? joinLines(built[n].segs.map((s) => textOf(s, built[n].chars))) : "");
  /* 複製 PDF 上選的字（⌘C）：給的是理順過的文字（斷行接回去、補空格），不是一行一段的原樣 */
  document.addEventListener("copy", (e) => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount || !e.clipboardData) return;
    const r = sel.getRangeAt(0);
    if (!layerOf(r.startContainer) && !layerOf(r.endContainer)) return;
    const s = PR.pdfSelection();
    if (!s) return;
    e.clipboardData.setData("text/plain", s.quote);
    e.preventDefault();
  });
  /* 給測試用：分行、排序、合併行 */
  PR.pdfSegs = (chars) => order(segment(chars));
  PR.pdfLines = (chars) => order(segment(chars)).map((s) => ({ text: textOf(s, chars), x0: s.x0, y0: s.y0, x1: s.x1, y1: s.y1 }));
  PR.pdfJoinLines = joinLines;

  /* ---------- 畫線、筆記、提問在 PDF 上的標記 ----------
     畫線／筆記：螢光筆底色或底線。提問：只有一道細點線，不蓋底色（之後還能在同一段上畫螢光筆）。
     框選的區域（region）：一圈細框。筆記和提問在標記末端有一顆小圓點，點它打開便利貼（sticky.js）。
     標記不吃滑鼠事件（畫過的地方才能再選字、再畫），點擊用座標判斷。 */
  const pct = (v) => (v * 100).toFixed(3) + "%";
  function markHtml(x, openId, n) {
    const id = PR.esc(x.id), isQ = x.kind === "question", on = x.id === openId || (PR.pvActiveId && PR.pvActiveId() === x.id) ? " active" : "";
    let h = "", bx, by;
    if (n && n !== x.page) {  // 跨頁框選：這一頁上的那一塊（小圓點只在第一頁）
      const s = (x.spans || []).find((sp) => sp.page === n);
      if (!s) return "";
      const [x0, y0, x1, y1] = s.rect;
      return '<div class="pv-area' + (isQ ? " q" : "") + on + '" data-note="' + id + '" style="left:' + pct(x0) + ";top:" + pct(y0) + ";width:" + pct(x1 - x0) + ";height:" + pct(y1 - y0) + '"></div>';
    }
    if (Array.isArray(x.region)) {
      const [x0, y0, x1, y1] = x.region;
      h = '<div class="pv-area' + (isQ ? " q" : "") + on + '" data-note="' + id + '" style="left:' + pct(x0) + ";top:" + pct(y0) + ";width:" + pct(x1 - x0) + ";height:" + pct(y1 - y0) + '"></div>';
      bx = x1; by = y0;
    } else {
      const cls = (isQ ? " q" : " c-" + (x.color || "yellow") + (x.style === "underline" ? " s-ul" : "")) + on;
      const rects = PR.markPreview && PR.markPreview.id === x.id ? PR.markPreview.rects : x.rects;  // 正在拖頭尾改範圍（pdfpick.js）
      h = rects.map(([x0, y0, x1, y1]) => '<div class="pv-mark' + cls + '" data-note="' + id + '" style="left:' + pct(x0) + ";top:" + pct(y0) + ";width:" + pct(x1 - x0) + ";height:" + pct(y1 - y0) + '"></div>').join("");
      const last = rects[rects.length - 1] || [0, 0, 0, 0];
      bx = last[2]; by = last[1];
    }
    if ((x.kind !== "highlight" || x.region) && !x.temp) {
      const state = isQ ? (PR.asking && PR.asking.has(x.id) ? " busy" : PR.repliesTo && PR.repliesTo(x.id).length ? " done" : "") : "";
      h += '<button class="pv-badge' + (isQ ? " q" : " c-" + (x.color || "yellow")) + state + on + '" data-note="' + id + '" style="left:' + pct(bx) + ";top:" + pct(by) + '" title="' + PR.esc((x.body || "").slice(0, 90)) + '">' + (isQ ? "?" : "") + "</button>";
    }
    return h;
  }
  PR.renderPdfMarks = function (only) {
    const nodes = PR.pageNodes ? PR.pageNodes() : [];
    const notes = PR.myNotes().filter((x) => x.side === "pdf" && (Array.isArray(x.rects) || Array.isArray(x.region)));
    const draft = PR.stickyDraft && PR.stickyDraft();
    if (draft && (draft.rects || draft.region) && !notes.some((x) => x.id === draft.id)) notes.push(draft);  // 正在寫的草稿、正在翻譯的那一段
    const openId = PR.stickyNote && PR.stickyNote();
    // 只重畫一頁時，那一頁上跨頁的框連帶畫到它跨過去的頁
    const also = new Set();
    if (only) notes.forEach((x) => { if (x.page === only) (x.spans || []).forEach((sp) => also.add(sp.page)); });
    nodes.forEach((entry, i) => {
      const n = i + 1;
      if (only && only !== n && !also.has(n)) return;
      if (!entry.marks) { entry.marks = document.createElement("div"); entry.marks.className = "pv-marks"; entry.node.append(entry.marks); }
      entry.marks.innerHTML = notes.filter((x) => x.page === n || (x.spans || []).some((s) => s.page === n)).map((x) => markHtml(x, openId, n)).join("");
    });
  };

  /* 點在哪條標記上：框最小的那條（疊在一起時點得到上面短的）。框選區域不算，它只認小圓點 */
  function noteAt(page, x, y) {
    let best = null, area = Infinity;
    for (const n of PR.myNotes()) {
      if (n.side !== "pdf" || n.page !== page || !Array.isArray(n.rects)) continue;
      for (const [x0, y0, x1, y1] of n.rects) {
        const a = (x1 - x0) * (y1 - y0);
        if (x >= x0 && x <= x1 && y >= y0 - 0.002 && y <= y1 + 0.002 && a < area) { best = { note: n, rect: [x0, y0, x1, y1] }; area = a; }
      }
    }
    return best;
  }
  const pointIn = (page, e) => { const r = page.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, r]; };
  /* 這次滑鼠事件落在哪條標記上（沒有回 null）；邊註欄用它決定畫哪一條連線 */
  PR.pdfNoteAt = function (e) {
    const page = e.target.closest && e.target.closest("#pageview .pv-page");
    if (!page) return null;
    const [x, y] = pointIn(page, e);
    const hit = noteAt(+page.dataset.n, x, y);
    return hit ? hit.note.id : null;
  };
  /* 點標記：畫線彈改色選單，筆記和提問打開便利貼 */
  document.addEventListener("click", (e) => {
    const page = e.target.closest && e.target.closest("#pageview .pv-page");
    if (!page || e.target.closest(".pv-sticky, .pv-badge, a, button, textarea, input") || document.body.classList.contains("region-mode") || document.body.classList.contains("recall")) return;  // recall：背誦模式，點一下是掀開（pagenote-plus.js）
    if (String(getSelection())) return;  // 正在選字
    const [x, y, r] = pointIn(page, e);
    const hit = noteAt(+page.dataset.n, x, y);
    if (!hit) return;
    e.stopPropagation();
    const [x0, y0, x1, y1] = hit.rect;
    const box = { left: r.left + x0 * r.width, top: r.top + y0 * r.height - 8, width: (x1 - x0) * r.width, height: (y1 - y0) * r.height + 18 };  // 上下多留一點：選單不要蓋到頭尾的把手
    box.right = box.left + box.width; box.bottom = box.top + box.height;
    PR.noteMarkClick({ getBoundingClientRect: () => box }, hit.note);
  }, true);
  /* 滑到標記上：游標換成手指，看得出可以點 */
  document.addEventListener("mousemove", PR.throttle(() => {
    const e = lastMove, page = e && e.target.closest && e.target.closest("#pageview .pv-page");
    PR.$$(".pv-page.on-mark").forEach((p) => p !== page && p.classList.remove("on-mark"));
    if (!page || e.buttons) return;
    const [x, y] = pointIn(page, e);
    page.classList.toggle("on-mark", !!noteAt(+page.dataset.n, x, y));
  }, 60));
  let lastMove = null;
  document.addEventListener("mousemove", (e) => { lastMove = e; }, true);
})(window.PR);
