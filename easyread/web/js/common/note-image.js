/* 筆記裡的圖片（blocks.js 的圖片區塊用）：一塊可以放好幾張，並排、格狀、輪播；每一張可以拖著改大小、裁切、轉、加邊框、寫圖說、放大看、在上面畫。
   存的還是 Markdown，記在方括號裡，用 | 分開：![圖說|50%|left|crop=.1,.1,.8,.8|rot=90|frame](clips/a.png)
   - 一行放好幾個 ![…](…) 就是同一排；第一張可以帶 grid（格狀）、slide（輪播）。
   - 50%：寬度（以前的筆記 ![50%](…) 一樣認得）；left／right／center：靠哪邊；left、right 時文字不繞圖（保持一塊一塊好搬）。
   - src 是 /read/…#page=3 或 /note/…：畫成那一頁、那份筆記的卡片（點了打開）；clips/….webm：錄音。
   平常排好的樣子由 PR.nImg.html 給；拖、點都在這裡處理，改完叫編輯器存（ed.setText）。
   純函式（tests/test_note_image.cjs）：PR.nImg.parse、PR.nImg.text、PR.nImg.widths。 */
(function (PR) {
  "use strict";
  const ONE = /!\[([^\]\n]*)\]\(([^)\s]+)\)/g;
  const STYLES = ["round", "frame", "shadow", "polaroid"], LAYOUTS = ["grid", "slide"];
  const nImg = (PR.nImg = {});
  /* 一塊的 Markdown → [{cap, src, w, a, crop, rot, style, layout, o}] */
  nImg.parse = function (text) {
    const out = [];
    for (const m of String(text || "").matchAll(ONE)) {
      const parts = m[1].split("|").map((s) => s.trim()), x = { cap: "", src: m[2] };
      parts.forEach((p, i) => {
        let k;
        if ((k = /^(\d{1,3}(?:\.\d+)?)%$/.exec(p))) x.w = Math.max(5, Math.min(100, +k[1]));
        else if (/^(left|right|center)$/.test(p)) x.a = p;
        else if ((k = /^crop=([\d.]+),([\d.]+),([\d.]+),([\d.]+)$/.exec(p))) x.crop = k.slice(1).map(Number);
        else if ((k = /^rot=(90|180|270)$/.exec(p))) x.rot = +k[1];
        else if ((k = /^o=(clips\/[\w.\-]+)$/.exec(p))) x.o = k[1];
        else if (STYLES.includes(p)) x.style = p;
        else if (LAYOUTS.includes(p)) x.layout = p;
        else if (p === "board") x.board = 1;
        else if (i === 0) x.cap = p;
      });
      out.push(x);
    }
    return out;
  };
  nImg.text = (list) => list.map((x) => {
    const p = [String(x.cap || "").replace(/[|\]\[\n]/g, " ").trim()];
    if (x.w) p.push(+(+x.w).toFixed(1) + "%");
    if (x.a) p.push(x.a);
    if (x.crop) p.push("crop=" + x.crop.map((v) => +(+v).toFixed(4)).join(","));
    if (x.rot) p.push("rot=" + x.rot);
    if (x.style) p.push(x.style);
    if (x.layout) p.push(x.layout);
    if (x.board) p.push("board");
    if (x.o) p.push("o=" + x.o);
    return "![" + (p.length === 1 ? p[0] : p.join("|")) + "](" + x.src + ")";
  }).join(" ");
  /* 同一排每一張佔幾 %：都沒指定就照長寬比分（每張一樣高）；有指定的照指定、剩下的平分。總和不超過 100 */
  nImg.widths = function (list, ratios) {
    const n = list.length;
    if (n === 1) return [list[0].w || 100];
    const set = list.filter((x) => x.w), sum = set.reduce((s, x) => s + x.w, 0);
    if (!set.length) { const r = list.map((_, i) => ratios[i] || 1.4), t = r.reduce((a, b) => a + b, 0); return r.map((v) => v / t * 100); }
    const rest = n - set.length, share = rest ? Math.max(8, (100 - Math.min(100 - rest * 8, sum)) / rest) : 0, raw = list.map((x) => x.w || share), t = raw.reduce((a, b) => a + b, 0);
    return raw.map((v) => (t > 100 || (rest === 0 && t > 99) ? v / t * 100 : v));
  };
  if (typeof document === "undefined" || !document.body || !PR.el) return;

  const ratio = {};  // src → 寬／高（載過一次就記著，重畫時不跳）
  const urlOf = (src) => (/^clips\//.test(src) ? (PR.imageUrl ? PR.imageUrl(src) : src) : src);
  const t = PR.t, ic = (n) => PR.icon(n, "sm");
  const aspect = (x) => { let r = ratio[x.src] || 0; if (r && x.crop) r = r * x.crop[2] / x.crop[3]; if (r && x.rot % 180) r = 1 / r; return r; };
  const doc = /^\/(read|note)\/([\w-]+)(?:[?#](.*))?$/;
  /* 文件的一頁、另一份筆記：畫成卡片 */
  function cardHtml(x) {
    const m = doc.exec(x.src), page = +((m[3] || "").match(/page=(\d+)/) || [])[1] || 1;
    return '<a class="im-doc" href="' + PR.esc(x.src) + '">' + (m[1] === "read" ? '<img alt="" loading="lazy" src="/p/' + m[2] + "/pages/page-" + String(page).padStart(3, "0") + '.webp?w=1000&v=2">' : '<span class="im-note">' + ic("notes") + "</span>") + '<span class="im-dt"><b>' + PR.esc(x.cap || (m[1] === "read" ? t("文件") : t("筆記"))) + "</b>" + (m[1] === "read" ? "<em>p." + page + "</em>" : "") + "</span></a>";
  }
  const audio = (x) => '<div class="im-audio"><button type="button" data-im="play">' + ic("play") + '</button><span class="im-wave">' + Array.from({ length: 36 }, (_, i) => '<i style="height:' + (22 + Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.6)) * 78).toFixed(0) + '%"></i>').join("") + "</span><em>" + PR.esc(x.cap || "") + '</em><audio preload="none" src="' + PR.esc(urlOf(x.src)) + '"></audio></div>';
  function pic(x, k, w, many) {
    if (doc.test(x.src)) return '<figure class="im doc" data-k="' + k + '" style="width:' + w.toFixed(3) + '%">' + cardHtml(x) + "</figure>";
    if (/\.(webm|mp3|m4a|wav)$/i.test(x.src)) return '<figure class="im aud" data-k="' + k + '">' + audio(x) + "</figure>";
    const r = aspect(x), c = x.crop, img = '<img alt="' + PR.esc(x.cap || "") + '" draggable="false" loading="lazy" data-src="' + PR.esc(x.src) + '" src="' + PR.esc(urlOf(x.src)) + '" style="' + (c ? "object-view-box:inset(" + [c[1], 1 - c[0] - c[2], 1 - c[1] - c[3], c[0]].map((v) => (v * 100).toFixed(2) + "%").join(" ") + ");" : "") + (x.rot ? "rotate:" + x.rot + "deg;" : "") + '">';
    return '<figure class="im' + (x.board ? " board" : "") + (x.style ? " s-" + x.style : "") + (x.rot % 180 ? " turned" : "") + '" data-k="' + k + '" style="width:' + w.toFixed(3) + '%"><div class="im-f"' + (r ? ' style="aspect-ratio:' + r.toFixed(4) + '"' : "") + ">" + img + (many && k ? '<i class="im-gap" data-im="gap" title="' + t("拖著分配左右的寬度") + '"></i>' : "") + '<i class="im-h l" data-im="size"></i><i class="im-h r" data-im="size"></i></div><figcaption data-im="cap" class="' + (x.cap ? "" : "none") + '">' + (x.cap ? PR.md(x.cap, { cite: false, xref: false }) : t("加圖說…")) + "</figcaption></figure>";
  }
  nImg.html = function (text) {
    const list = nImg.parse(text), lay = (list[0] || {}).layout || "", w = nImg.widths(list, list.map(aspect)), a = list.length === 1 ? list[0].a || "" : (list[0] || {}).a || "";
    if (lay === "slide" && list.length > 1) return '<div class="im-row slide" data-at="0"><div class="im-track">' + list.map((x, k) => pic(Object.assign({}, x), k, 100, false)).join("") + '</div><button type="button" class="im-nav p" data-im="prev">' + ic("back") + '</button><button type="button" class="im-nav n" data-im="next">' + ic("next") + '</button><div class="im-dotsr">' + list.map((_, k) => '<i class="' + (k ? "" : "on") + '"></i>').join("") + "</div></div>";
    if (lay === "grid" && list.length > 1) return '<div class="im-row grid" style="--c:' + Math.min(4, list.length <= 4 ? 2 + (list.length === 3 ? 1 : 0) : 3) + '">' + list.map((x, k) => pic(x, k, 100, false)).join("") + "</div>";
    return '<div class="im-row' + (a ? " a-" + a : "") + (list.length > 1 ? " many" : "") + '" data-t="' + PR.esc(text) + '">' + list.map((x, k) => pic(x, k, w[k], list.length > 1)).join("") + "</div>";
  };
  /* 圖載好：記長寬比；同一排的寬度照比例重算 */
  document.addEventListener("load", (e) => {
    const img = e.target;
    if (!img || img.tagName !== "IMG" || !img.dataset || !img.dataset.src || !img.closest(".im")) return;
    if (ratio[img.dataset.src] || !img.naturalWidth) return;
    ratio[img.dataset.src] = img.naturalWidth / img.naturalHeight;
    const row = img.closest(".im-row"), b = row && row.closest(".bk-b"), ed = edOf(row);
    if (b && ed) ed.api.repaintBlock(b.dataset.id);
    else if (row && row.dataset.t && row.querySelectorAll(":scope > .im").length > 1) { const n = PR.el("div", {}, nImg.html(row.dataset.t)); row.replaceWith(n.firstChild); }  // 只給看的（縮圖、投影片、匯出）：直接換掉那一排
  }, true);

  /* ---------- 哪一個編輯器 ---------- */
  const editors = new Set();
  nImg.attach = (root, api) => { editors.add({ root, api }); };
  const edOf = (el) => { let best = null; for (const e of editors) { if (!e.root.isConnected) { editors.delete(e); continue; } if (el && e.root.contains(el) && (!best || best.root.contains(e.root))) best = e; } return best; };
  nImg.edOf = edOf;
  function at(el) {
    const fig = el.closest(".im"), row = el.closest(".im-row"), b = el.closest(".bk-b"), ed = edOf(row);
    if (!b || !ed) return null;
    const list = nImg.parse(ed.api.textOf(b.dataset.id));
    return { fig, row, b, ed, id: b.dataset.id, list, k: fig ? +fig.dataset.k : 0, x: fig ? list[+fig.dataset.k] : null };
  }
  const put = (c, list) => { if (!list.length) c.ed.api.removeBlock(c.id); else c.ed.api.setText(c.id, nImg.text(list)); };

  /* ---------- 上面那排小工具 ---------- */
  let bar = null, on = null;
  function show(fig) {
    const c = at(fig);
    if (!c || c.fig.classList.contains("aud") || c.b.closest(".bk-preview")) return hide();
    if (bar && on === fig) return;
    hide();
    on = fig;
    const b = (k, icon, title, sel) => '<button type="button" data-ib="' + k + '" class="' + (sel ? "on" : "") + '" title="' + PR.esc(title) + '">' + ic(icon) + "</button>", x = c.x, many = c.list.length > 1, isDoc = c.fig.classList.contains("doc");
    bar = PR.el("div", { class: "im-bar bk-keep" }, (many ? b("lay", c.list[0].layout === "grid" ? "grid" : c.list[0].layout === "slide" ? "present" : "cols3", t("排法：並排、格狀、輪播")) : b("left", "alignl", t("靠左"), x.a === "left") + b("center", "alignc", t("置中"), !x.a || x.a === "center") + b("right", "alignr", t("靠右"), x.a === "right")) + "<s></s>" + b("size", "expand", t("大小")) +
      (isDoc ? "" : x.board ? b("board", "draw", t("繼續畫（點兩下）")) : b("crop", "crop", t("裁切"), !!x.crop) + b("rot", "rotate", t("轉 90 度")) + b("style", "blend", t("外框"), !!x.style) + b("draw", "pen", t("在圖上畫"), !!x.o) + b("zoom", "zoomIn", t("放大看（點兩下）"))) + "<s></s>" + b("more", "more", t("更多")));
    document.body.append(bar);
    place();
    requestAnimationFrame(() => bar && bar.classList.add("open"));
  }
  function place() { if (!bar || !on) return; if (!on.isConnected) return hide(); const r = on.getBoundingClientRect(), w = bar.offsetWidth; bar.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + "px"; bar.style.top = Math.max(54, r.top - 44 < 54 ? r.top + 8 : r.top - 42) + "px"; }
  function hide() { if (bar) bar.remove(); bar = null; on = null; }
  let hT = 0;
  document.addEventListener("mouseover", (e) => {
    if (drag || !e.target.closest) return;
    const f = e.target.closest(".bk-b .im");
    if (f || e.target.closest(".im-bar, #ctxmenu")) { clearTimeout(hT); if (f) show(f); }
    else if (bar) { clearTimeout(hT); hT = setTimeout(() => { if (!(PR.menuOpen && PR.menuOpen())) hide(); }, 220); }
  });
  addEventListener("scroll", () => { if (bar) place(); }, { passive: true, capture: true });
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("[data-ib]");
    if (!b || !on) return;
    e.preventDefault(); e.stopPropagation();
    const c = at(on), k = b.dataset.ib;
    if (!c) return hide();
    const { list, x } = c, save = () => { hide(); put(c, list); };
    if (k === "left" || k === "right" || k === "center") { if (k === "center") delete x.a; else x.a = k; if (k !== "center" && !x.w) x.w = 50; return save(); }
    if (k === "rot") { x.rot = ((x.rot || 0) + 90) % 360; if (!x.rot) delete x.rot; return save(); }
    if (k === "size") return PR.menu(b, [25, 33, 50, 66, 75, 100].map((v) => ({ label: v === 100 ? t("整排寬") : v + "%", checked: Math.round(x.w || (list.length === 1 ? 100 : 0)) === v, fn: () => { x.w = v; if (v === 100 && list.length === 1) delete x.w; save(); } })).concat(list.length > 1 ? ["-", { label: t("這一排平均分"), icon: "cols3", fn: () => { list.forEach((y) => delete y.w); save(); } }] : []));
    if (k === "style") return PR.menu(b, [["", t("沒有"), "x"], ["round", t("大圓角"), "box"], ["frame", t("細框"), "region"], ["shadow", t("浮起來"), "layers"], ["polaroid", t("拍立得"), "image"]].map(([v, label, icon]) => ({ label, icon, checked: (x.style || "") === v, fn: () => { if (v) x.style = v; else delete x.style; save(); } })));
    if (k === "lay") return PR.menu(b, [["", t("並排（一樣高）"), "cols3"], ["grid", t("格狀"), "grid"], ["slide", t("輪播"), "present"]].map(([v, label, icon]) => ({ label, icon, checked: (list[0].layout || "") === v, fn: () => { if (v) list[0].layout = v; else delete list[0].layout; save(); } })));
    if (k === "board") { hide(); return board(c); }
    if (k === "zoom") { hide(); return zoom(c); }
    if (k === "crop") { hide(); return crop(c); }
    if (k === "draw") { hide(); return draw(c); }
    if (k === "more") return PR.menu(b, [
      { label: t("在旁邊加圖…"), icon: "imgplus", fn: () => c.ed.api.pickImages((srcs) => { srcs.forEach((s, i) => list.splice(c.k + 1 + i, 0, { cap: "", src: s })); put(c, list); }) },
      { label: t("換一張…"), icon: "imgup", fn: () => c.ed.api.pickImages((srcs) => { x.src = srcs[0]; delete x.crop; delete x.o; put(c, list); }, true) },
      list.length > 1 ? { label: t("往左移"), icon: "back", disabled: c.k === 0, fn: () => { list.splice(c.k - 1, 0, list.splice(c.k, 1)[0]); fixLay(list); put(c, list); } } : null,
      list.length > 1 ? { label: t("拆成自己一塊"), icon: "newdoc", fn: () => { list.splice(c.k, 1); fixLay(list); delete x.w; c.ed.api.batch(() => { c.ed.api.setText(c.id, nImg.text(list)); c.ed.api.insertAfterId(c.id, nImg.text([x])); }); } } : { label: t("併進上面那排圖"), icon: "up", disabled: !c.ed.api.prevImage(c.id), fn: () => { const p = c.ed.api.prevImage(c.id); c.ed.api.batch(() => { c.ed.api.setText(p, c.ed.api.textOf(p) + " " + nImg.text(list.map((y) => Object.assign({}, y, { w: undefined, a: undefined })))); c.ed.api.removeBlock(c.id); }); } },
      x.o ? { label: t("還原成沒畫過的"), icon: "undo2", fn: () => { x.src = x.o; delete x.o; put(c, list); } } : null, "-",
      { label: t("複製圖片"), icon: "copy", fn: async () => { try { const r = await fetch(urlOf(x.src)), bl = await r.blob(), png = bl.type === "image/png" ? bl : await new Promise((res) => createImageBitmap(bl).then((bm) => { const cv = document.createElement("canvas"); cv.width = bm.width; cv.height = bm.height; cv.getContext("2d").drawImage(bm, 0, 0); cv.toBlob(res, "image/png"); })); await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]); PR.toast(t("已复制"), null, 1200); } catch (err) { PR.toast(PR.esc(err.message)); } } },
      { label: t("存檔"), icon: "download", fn: () => { const l = PR.el("a", { href: urlOf(x.src), download: (x.cap || "image").replace(/[\\/:*?"<>|]/g, " ") + "." + x.src.split(".").pop() }); document.body.append(l); l.click(); l.remove(); } }, "-",
      { label: list.length > 1 ? t("拿掉這張") : t("刪除"), icon: "trash", danger: true, fn: () => { list.splice(c.k, 1); fixLay(list); put(c, list); } },
    ].filter(Boolean));
  }, true);
  const fixLay = (l) => { const lay = l.map((x) => x.layout).find(Boolean); l.forEach((x) => delete x.layout); if (lay && l.length > 1) l[0].layout = lay; };

  /* ---------- 拖：改大小、分配左右、換位置 ---------- */
  let drag = null;
  document.addEventListener("pointerdown", (e) => {
    const h = e.target.closest && e.target.closest('.bk-b [data-im="size"], .bk-b [data-im="gap"]');
    if (h && e.button === 0) {
      const c = at(h);
      if (!c) return;
      e.preventDefault(); e.stopPropagation(); hide();
      const W = c.row.clientWidth, w0 = Array.from(c.row.querySelectorAll(":scope > .im")).map((f) => f.getBoundingClientRect().width / W * 100), gap = h.dataset.im === "gap", left = h.classList.contains("l"), figs = Array.from(c.row.querySelectorAll(":scope > .im"));
      drag = true; document.body.classList.add("im-sizing");
      const tip = PR.el("div", { class: "im-tip" }); document.body.append(tip);
      const move = (ev) => {
        const d = (ev.clientX - e.clientX) / W * 100, w = w0.slice();
        if (gap) { const s = w0[c.k - 1] + w0[c.k]; w[c.k - 1] = Math.max(8, Math.min(s - 8, w0[c.k - 1] + d)); w[c.k] = s - w[c.k - 1]; }
        else { const f = c.list.length === 1 && (!c.x.a || c.x.a === "center") ? 2 : 1; w[c.k] = Math.max(8, Math.min(100, w0[c.k] + (left ? -d : d) * f)); for (const s of [25, 33.3, 50, 66.7, 75, 100]) if (Math.abs(w[c.k] - s) < 1.4) w[c.k] = s; }  // 靠近常用的比例就吸過去
        c.w = w;
        figs.forEach((f, i) => { f.style.width = w[i].toFixed(3) + "%"; });
        tip.textContent = gap ? Math.round(w[c.k - 1]) + " : " + Math.round(w[c.k]) : Math.round(w[c.k]) + "%";
        tip.style.left = ev.clientX + 14 + "px"; tip.style.top = ev.clientY + 14 + "px";
      };
      const up = () => { removeEventListener("pointermove", move, true); removeEventListener("pointerup", up, true); tip.remove(); drag = null; document.body.classList.remove("im-sizing"); if (!c.w) return; if (gap) { c.list.forEach((x, i) => { x.w = c.w[i]; }); } else { c.x.w = c.w[c.k]; if (c.list.length === 1 && c.x.w > 99) delete c.x.w; } put(c, c.list); };
      addEventListener("pointermove", move, true); addEventListener("pointerup", up, true);
      return;
    }
    const f = e.target.closest && e.target.closest(".bk-b .im:not(.aud) .im-f, .bk-b .im.doc");
    if (!f || e.button !== 0 || e.target.closest("button, figcaption, [data-im]")) return;
    const c = at(f);
    if (!c) return;
    let ghost = null, spot = null;
    const move = (ev) => {
      if (!ghost) { if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 7) return; hide(); drag = true; ghost = f.cloneNode(true); ghost.className = "im-ghost"; const r = f.getBoundingClientRect(), s = Math.min(1, 190 / r.width); Object.assign(ghost.style, { width: r.width * s + "px", height: r.height * s + "px" }); document.body.append(ghost); c.fig.classList.add("moving"); }
      ghost.style.transform = "translate(" + (ev.clientX - 60) + "px," + (ev.clientY - 40) + "px)";
      document.querySelectorAll(".im-in, .im-line").forEach((x) => x.classList.remove("im-in", "im-line", "before", "after"));
      const o = document.elementsFromPoint(ev.clientX, ev.clientY).find((x) => x.closest && x.closest(".bk-b") && !x.closest(".im-ghost")), of = o && o.closest(".im"), ob = o && o.closest(".bk-b");
      spot = null;
      if (of && of !== c.fig && !of.classList.contains("aud") && edOf(of) === c.ed) { const r = of.getBoundingClientRect(), after = ev.clientX > r.left + r.width / 2; of.classList.add("im-in", after ? "after" : "before"); spot = { fig: of, after }; }
      else if (ob && edOf(ob) === c.ed && !of) { const r = ob.getBoundingClientRect(), after = ev.clientY > r.top + r.height / 2; ob.classList.add("im-line", after ? "after" : "before"); spot = { block: ob.dataset.id, after }; }
    };
    const up = () => {
      removeEventListener("pointermove", move, true); removeEventListener("pointerup", up, true);
      if (!ghost) return;
      ghost.remove(); drag = null; c.fig.classList.remove("moving");
      document.querySelectorAll(".im-in, .im-line").forEach((x) => x.classList.remove("im-in", "im-line", "before", "after"));
      const eat = (ev) => { ev.stopPropagation(); ev.preventDefault(); };  // 放開的那一下不算點
      addEventListener("click", eat, true); setTimeout(() => removeEventListener("click", eat, true), 60);
      if (!spot) return;
      const x = Object.assign({}, c.x); delete x.w; delete x.a; delete x.layout;
      if (spot.fig) {  // 放到別張旁邊：同一排
        const o = at(spot.fig), same = o.id === c.id;
        if (same) { const to = o.k + (spot.after ? 1 : 0), l = c.list; const [m] = l.splice(c.k, 1); l.splice(to > c.k ? to - 1 : to, 0, m); fixLay(l); return put(c, l); }
        o.list.splice(o.k + (spot.after ? 1 : 0), 0, x); o.list.forEach((y) => { delete y.w; delete y.a; }); fixLay(o.list);
        c.list.splice(c.k, 1); fixLay(c.list);
        return o.ed.api.batch(() => { o.ed.api.setText(o.id, nImg.text(o.list)); put(c, c.list); });
      }
      if (c.list.length === 1) return c.ed.api.moveBlock(c.id, spot.block, spot.after);
      c.list.splice(c.k, 1); fixLay(c.list);
      c.ed.api.batch(() => { c.ed.api.insertBeside(spot.block, nImg.text([x]), spot.after); put(c, c.list); });
    };
    addEventListener("pointermove", move, true); addEventListener("pointerup", up, true);
  }, true);

  /* ---------- 圖說、輪播、錄音、放大 ---------- */
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest(".bk-b [data-im]");
    if (!b) return;
    const k = b.dataset.im;
    if (k === "size" || k === "gap") return;
    e.stopPropagation(); e.preventDefault();
    if (k === "prev" || k === "next") { const r = b.closest(".im-row"), n = r.querySelectorAll(".im").length, i = (+r.dataset.at + (k === "next" ? 1 : n - 1)) % n; r.dataset.at = i; r.querySelector(".im-track").style.transform = "translateX(" + -100 * i + "%)"; r.querySelectorAll(".im-dotsr i").forEach((d, j) => d.classList.toggle("on", j === i)); return; }
    if (k === "play") { const a = b.parentElement.querySelector("audio"), box = b.parentElement; if (a.paused) { document.querySelectorAll(".im-audio audio").forEach((o) => o !== a && o.pause()); a.play(); } else a.pause(); a.onplay = a.onpause = a.onended = () => { b.innerHTML = ic(a.paused ? "play" : "pause"); box.classList.toggle("on", !a.paused); }; a.ontimeupdate = () => { const sm = /(\d+):(\d\d)\s*$/.exec(box.querySelector("em").textContent || ""), len = a.duration && isFinite(a.duration) ? a.duration : sm ? +sm[1] * 60 + +sm[2] : 30, p = a.currentTime / Math.max(1, len), w = box.querySelectorAll(".im-wave i"); w.forEach((i, j) => i.classList.toggle("p", j / w.length < p)); }; return; }
    if (k === "cap") {
      const c = at(b);
      if (!c || b.isContentEditable) return;
      hide();
      b.contentEditable = "plaintext-only"; b.classList.remove("none"); b.textContent = c.x.cap || ""; b.focus();
      const sel = getSelection(); sel.selectAllChildren(b); sel.collapseToEnd();  // 已經有字：接在後面寫
      const end = () => { b.removeEventListener("blur", end); const v = b.textContent.replace(/\s+/g, " ").trim(); b.contentEditable = "false"; const n = at(b); if (!n || !n.x) return; if (v !== (n.x.cap || "")) { n.x.cap = v; put(n, n.list); } else n.ed.api.repaintBlock(n.id); };
      b.addEventListener("blur", end);
      b.addEventListener("keydown", (ev) => { ev.stopPropagation(); if ((ev.key === "Enter" && !ev.isComposing) || ev.key === "Escape") { ev.preventDefault(); b.blur(); } });
    }
  }, true);
  document.addEventListener("mousedown", (e) => { if (e.target.closest && e.target.closest(".bk-b [data-im], .im-bar")) { if (!e.target.isContentEditable) e.preventDefault(); e.stopPropagation(); } }, true);
  document.addEventListener("dblclick", (e) => { const f = e.target.closest && e.target.closest(".bk-b .im:not(.aud):not(.doc) .im-f"); if (!f) return; e.preventDefault(); e.stopPropagation(); hide(); const c = at(f); if (c && c.x.board) board(c); else zoom(c); }, true);
  /* 把某一張圖換掉（上次沒收好的白板放回來時用，見 drafts.js）。bg：在圖上畫的，原本那張留著可以還原 */
  PR.swapPicture = function (root, ref, src, bg) {
    const img = root && root.querySelector('img[data-src="' + CSS.escape(ref) + '"]'), c = img && at(img);
    if (!c || !c.x) return false;
    if (bg) c.x.o = c.x.o || c.x.src;
    c.x.src = src;
    put(c, c.list);
    return true;
  };
  /* 白板：打開來繼續畫，存成新的一張換上去 */
  function board(c) { if (PR.openBoard) PR.openBoard({ ref: c.x.src, src: urlOf(c.x.src), upload: c.ed.api.upload, onDone: (src) => { c.x.src = src; put(c, c.list); } }); }

  function zoom(c) {  // 放大看：整份筆記的圖都能左右換
    if (!c) return;
    const all = Array.from(c.ed.root.querySelectorAll(".im:not(.aud):not(.doc) img")), cur = c.fig.querySelector("img");
    let i = Math.max(0, all.indexOf(cur)), z = 1, tx = 0, ty = 0, pan = null;
    const box = PR.el("div", { class: "gb" });
    document.body.append(box);
    const draw = (d) => { const s = all[i], cap = s.closest(".im").querySelector("figcaption"); z = 1; tx = ty = 0; box.innerHTML = '<div class="gb-im"></div>' + (all.length > 1 ? '<button class="gb-n prev">' + PR.icon("back") + '</button><button class="gb-n next">' + PR.icon("next") + "</button>" : "") + '<div class="gb-cap"><p>' + (cap && !cap.classList.contains("none") ? cap.innerHTML : "") + "</p></div>"; const im = s.cloneNode(); im.removeAttribute("loading"); box.querySelector(".gb-im").append(im); if (d) im.animate([{ opacity: 0, translate: d * 46 + "px 0" }, { opacity: 1, translate: "0 0" }], { duration: 280, easing: "cubic-bezier(.22,1,.3,1)" }); };
    const go = (d) => { i = (i + d + all.length) % all.length; draw(d); };
    const close = () => { document.removeEventListener("keydown", key, true); box.classList.remove("open"); setTimeout(() => box.remove(), 220); };
    const key = (e) => { if (e.key === "Escape") close(); else if (/^Arrow(Left|Right)$/.test(e.key) && all.length > 1) go(e.key === "ArrowRight" ? 1 : -1); else return; e.preventDefault(); e.stopImmediatePropagation(); };
    const apply = () => { const m = box.querySelector(".gb-im img"); if (m) m.style.transform = "translate(" + tx + "px," + ty + "px) scale(" + z + ")"; };
    document.addEventListener("keydown", key, true);
    box.addEventListener("click", (e) => { if (e.target.closest(".prev")) return go(-1); if (e.target.closest(".next")) return go(1); if (e.target.tagName !== "IMG" || z === 1) { if (!(pan && pan.m)) close(); } });
    box.addEventListener("wheel", (e) => { e.preventDefault(); const r = box.querySelector(".gb-im").getBoundingClientRect(), cx = e.clientX - r.left - r.width / 2, cy = e.clientY - r.top - r.height / 2, n = Math.max(1, Math.min(8, z * Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.008))); tx = n === 1 ? 0 : cx - (cx - tx) * n / z; ty = n === 1 ? 0 : cy - (cy - ty) * n / z; z = n; apply(); }, { passive: false });
    box.addEventListener("pointerdown", (e) => { pan = { x: e.clientX, y: e.clientY, tx, ty, m: false }; }); box.addEventListener("pointermove", (e) => { if (!pan || !e.buttons) return; if (Math.hypot(e.clientX - pan.x, e.clientY - pan.y) > 3) pan.m = true; if (z > 1) { tx = pan.tx + e.clientX - pan.x; ty = pan.ty + e.clientY - pan.y; apply(); } });
    draw(); requestAnimationFrame(() => box.classList.add("open"));
  }

  /* ---------- 裁切：框拉一拉，原圖不動 ---------- */
  function crop(c) {
    const src = urlOf(c.x.src), box = PR.el("div", { class: "gb crop" }, '<div class="cr-w"><img draggable="false" src="' + PR.esc(src) + '"><div class="cr-b">' + ["nw", "n", "ne", "e", "se", "s", "sw", "w"].map((d) => '<i data-d="' + d + '"></i>').join("") + '</div></div><div class="gb-cap"><div class="gb-do">' + [["", t("自由")], ["1", "1:1"], ["1.3333", "4:3"], ["1.7778", "16:9"]].map(([v, l]) => '<button data-r="' + v + '">' + l + "</button>").join("") + '<s></s><button data-c="reset">' + t("整張") + '</button><button data-c="x">' + t("取消") + '</button><button data-c="ok" class="ok">' + t("裁切") + "</button></div></div>");
    document.body.append(box); requestAnimationFrame(() => box.classList.add("open"));
    const b = box.querySelector(".cr-b"), im = box.querySelector("img");
    let r = (c.x.crop || [0, 0, 1, 1]).slice(), lock = 0;
    const paint = () => Object.assign(b.style, { left: r[0] * 100 + "%", top: r[1] * 100 + "%", width: r[2] * 100 + "%", height: r[3] * 100 + "%" });
    paint();
    const close = () => { document.removeEventListener("keydown", key, true); box.classList.remove("open"); setTimeout(() => box.remove(), 220); };
    const ok = () => { if (r[2] > 0.995 && r[3] > 0.995) delete c.x.crop; else c.x.crop = r; put(c, c.list); close(); };
    const key = (e) => { if (e.key === "Escape") close(); else if (e.key === "Enter") ok(); else return; e.preventDefault(); e.stopImmediatePropagation(); };
    document.addEventListener("keydown", key, true);
    b.addEventListener("pointerdown", (e) => {
      e.preventDefault(); b.setPointerCapture(e.pointerId);
      const d = e.target.dataset.d || "move", R = im.getBoundingClientRect(), s = r.slice(), x0 = e.clientX, y0 = e.clientY, asp = im.naturalWidth / im.naturalHeight || 1;
      const mv = (ev) => {
        const dx = (ev.clientX - x0) / R.width, dy = (ev.clientY - y0) / R.height;
        let [x, y, w, h] = s;
        if (d === "move") { x = Math.max(0, Math.min(1 - w, x + dx)); y = Math.max(0, Math.min(1 - h, y + dy)); }
        else {
          if (d.includes("e")) w = Math.max(0.05, Math.min(1 - x, w + dx)); if (d.includes("s")) h = Math.max(0.05, Math.min(1 - y, h + dy));
          if (d.includes("w")) { const n = Math.max(0, Math.min(x + w - 0.05, x + dx)); w += x - n; x = n; } if (d.includes("n")) { const n = Math.max(0, Math.min(y + h - 0.05, y + dy)); h += y - n; y = n; }
          if (lock) { if (d === "n" || d === "s") w = Math.min(1 - x, h * lock / asp); h = w * asp / lock; if (y + h > 1) { h = 1 - y; w = h * lock / asp; } }
        }
        r = [x, y, w, h]; paint();
      };
      const up = () => { b.removeEventListener("pointermove", mv); b.removeEventListener("pointerup", up); };
      b.addEventListener("pointermove", mv); b.addEventListener("pointerup", up);
    });
    box.addEventListener("click", (e) => {
      const k = e.target.closest("[data-c]"), q = e.target.closest("[data-r]");
      if (q) { lock = +q.dataset.r || 0; box.querySelectorAll("[data-r]").forEach((x) => x.classList.toggle("on", x === q)); if (lock) { const asp = im.naturalWidth / im.naturalHeight || 1; let w = r[2], h = w * asp / lock; if (r[1] + h > 1) { h = 1 - r[1]; w = h * lock / asp; } r = [r[0], r[1], w, h]; paint(); } return; }
      if (k) { if (k.dataset.c === "ok") ok(); else if (k.dataset.c === "reset") { r = [0, 0, 1, 1]; paint(); } else close(); }
    });
  }

  /* ---------- 在圖上畫（用白板的畫筆，board.js）：畫好合成一張新的圖，原本那張留著可以還原 ---------- */
  function draw(c) {
    if (!PR.openBoard) return;
    PR.openBoard({ ref: c.x.src, bg: urlOf(c.x.src), title: t("在圖上畫"), onSave: async (data, toBlob) => {
      const blob = await toBlob();
      const src = await c.ed.api.upload(new File([blob], "draw.png", { type: "image/png" }));
      if (!src) return;
      c.x.o = c.x.o || c.x.src; c.x.src = src; put(c, c.list);
    } });
  }
})(typeof window !== "undefined" && window.PR ? window.PR : globalThis.PR || (globalThis.PR = {}));
