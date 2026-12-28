/* 筆記匯出：PDF、Word、一整張長圖、單一個 HTML 檔、Markdown（含圖）。
   PDF 和長圖靠 /note/<id>?print=1——同一份筆記，只排內容、白底、每頁分開（這支的下半段就是那個樣子）；
   桌面版在背景開一個看不到的視窗印（electron/main.cjs 的 easyread:note-print），瀏覽器裡就用系統的列印。 */
(function (PR) {
  "use strict";
  const t = PR.t, id = (location.pathname.match(/\/note\/([^/?#]+)/) || [])[1] || "";
  const desk = () => { try { return (window.top && window.top.easyreadDesktop) || window.easyreadDesktop || null; } catch (e) { return window.easyreadDesktop || null; } };
  const fname = () => ((PR.note.st.note.title || "").trim() || t("未命名筆記")).replace(/[\\/:*?"<>|\n]/g, "_").slice(0, 80);
  function save(blob, ext) { const l = PR.el("a", { href: URL.createObjectURL(blob), download: fname() + "." + ext }); document.body.append(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(l.href), 8000); }
  const post = async (path, body, ct) => { const r = await fetch(PR.note.url + path, { method: "POST", headers: { "Content-Type": ct || "application/json", "X-Token": PR.token || "" }, body }); if (!r.ok) throw new Error(((await r.json().catch(() => ({}))).error) || "HTTP " + r.status); return r.blob(); };
  const settle = async () => { PR.note.st.note.body = PR.notePages.value(); PR.note.queue({ body: PR.note.st.note.body }); PR.note.flush(); await new Promise((r) => setTimeout(r, 500)); };
  async function boards(md) {  // 白板的 SVG → PNG（Word 用）
    const out = {};
    for (const src of new Set(Array.from(md.matchAll(/clips\/[\w.\-]+\.svg/g)).map((m) => m[0]))) try { const im = new Image(); im.src = PR.imageUrl(src); await im.decode(); const k = Math.min(3, 1800 / im.naturalWidth), cv = document.createElement("canvas"); cv.width = im.naturalWidth * k; cv.height = im.naturalHeight * k; cv.getContext("2d").drawImage(im, 0, 0, cv.width, cv.height); out[src] = cv.toDataURL("image/png"); } catch (e) { /* 這一張畫不出來就跳過 */ }
    return out;
  }
  const dataUrl = async (u) => { const b = await (await fetch(u)).blob(); return new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); }); };
  /* 單一個 HTML：把用得到的樣式挑出來、圖和公式的字型都包進去，寄給別人打開就是這個樣子 */
  async function html() {
    const box = PR.el("div", { class: "np-sheet" }), n = PR.note.st.note, theme = document.documentElement.dataset.theme;
    box.style.cssText = "position:absolute;left:-9999px;top:0;width:820px"; document.body.append(box);
    box.innerHTML = '<h1 class="np-title">' + PR.esc(n.title || "") + "</h1>"; const ps = PR.pagesSplit(PR.notePages.value());
    ps.forEach((p, i) => { const s = PR.el("section", { class: "np-pg" }, ps.length > 1 ? '<h2 class="np-pt">' + PR.esc(PR.pageName(p, i)) + "</h2>" : ""), e = PR.el("div"); s.append(e); box.append(s); PR.blockEditor(e, { value: p.md, readonly: true }); });
    box.querySelectorAll(".tv-x:not(.kb-c), .im-h, .im-gap, .bk-tools, .bk-menu").forEach((x) => x.remove());
    await new Promise((r) => setTimeout(r, 400));
    for (const im of box.querySelectorAll("img")) { im.removeAttribute("loading"); try { im.src = await dataUrl(im.src); } catch (e) { im.remove(); } }
    const css = [], fonts = new Set(Array.from(box.querySelectorAll(".katex *")).map((x) => getComputedStyle(x).fontFamily.split(",")[0].replace(/["']/g, "").trim()).filter((f) => /^KaTeX/.test(f)));
    const hits = (sel) => { try { const q = sel.replace(/::?(before|after|hover|focus[\w-]*|active|placeholder|marker|selection|-webkit-[\w-]+)(\([^)]*\))?/g, "") || "*"; return !!box.querySelector(q) || box.matches(q); } catch (e) { return false; } };
    const eat = (rules, base) => { let s = ""; for (const r of rules) { if (r.type === 5 && fonts.has((r.style.getPropertyValue("font-family") || "").replace(/["']/g, "").trim())) { const m = /url\(["']?([^"')]+\.woff2)/.exec(r.cssText); if (m) s += "@@" + new URL(m[1], base).href + "|" + r.style.getPropertyValue("font-family") + "|" + (r.style.getPropertyValue("font-weight") || "normal") + "|" + (r.style.getPropertyValue("font-style") || "normal") + "@@"; } else if (r.type === 1) { if (r.selectorText.split(",").some((q) => hits(q.trim().replace(/^(html|:root)[^\s>]*\s+/, "").replace(/^body[^\s>]*\s+/, "")))) s += r.cssText; } else if (r.type === 4 && matchMedia(r.conditionText).matches) s += eat(r.cssRules, base); else if (r.type === 7) s += r.cssText; } return s; };
    for (const sh of document.styleSheets) try { css.push(eat(sh.cssRules, sh.href || location.href)); } catch (e) { /* 讀不到的樣式表 */ }
    let all = css.join("\n"); for (const m of Array.from(all.matchAll(/@@(.*?)\|(.*?)\|(.*?)\|(.*?)@@/g))) all = all.replace(m[0], "@font-face{font-family:" + m[2] + ";font-weight:" + m[3] + ";font-style:" + m[4] + ";src:url(" + await dataUrl(m[1]) + ") format('woff2')}");
    const inner = box.innerHTML, now = getComputedStyle(box), need = new Set(Array.from((all + inner).matchAll(/var\((--[\w-]+)/g)).map((m) => m[1]));
    const vars = Array.from(need).map((k) => [k, now.getPropertyValue(k).trim()]).filter((x) => x[1]).map((x) => x[0] + ":" + x[1]).join(";");  // 顏色這些變數直接算好帶著（有些是換風格時才設上去的）
    box.remove();
    save(new Blob(["<!doctype html><html lang=\"zh-Hant\" data-theme=\"" + theme + "\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>" + PR.esc(n.title || "") + "</title><style>" + all.replace(/<\/style/gi, "<\\/style") + "\n:root{" + vars + "}\nbody{margin:0;background:var(--sheet);color:var(--ink);font-family:'Geist','IBM Plex Sans TC','PingFang TC','Microsoft JhengHei',system-ui,sans-serif}.np-sheet{max-width:820px;margin:0 auto;padding:52px 26px 90px}</style></head><body><div class=\"np-sheet\">" + inner + "</div></body></html>"], { type: "text/html" }), "html");
  }
  async function print(as) {
    const d = desk(), path = "/note/" + id + "?print=1";
    if (!d || !d.notePrint) { if (as === "png") return PR.toast(t("長圖要在 FOLI 桌面版裡存")); const w = window.open(path + "&go=1", "_blank"); if (!w) PR.toast(t("瀏覽器擋住了新視窗")); return; }
    const pdf = await d.notePrint({ path, long: as === "png" });
    if (as === "pdf") return save(new Blob([pdf], { type: "application/pdf" }), "pdf");
    save(await post("/png", new Blob([pdf], { type: "application/pdf" }), "application/pdf"), "png");
  }
  PR.noteExport = async function (as) {
    if (as === "md") return;
    PR.toast(t("正在匯出…"), null, 60000);
    try {
      await settle();
      if (as === "docx") save(await post("/docx", JSON.stringify({ pngs: await boards(PR.note.st.note.body) })), "docx");
      else if (as === "html") await html();
      else if (as === "zip") save(await (await fetch(PR.note.url + "/export.zip")).blob(), "zip");
      else await print(as);
      PR.toast(t("匯出好了"), null, 1600);
    } catch (e) { PR.toast(t("匯出失敗：{msg}", { msg: PR.esc(e.message) }), null, 6000); }
  };
  PR.noteExportItems = () => [{ label: "PDF", icon: "pdf", fn: () => PR.noteExport("pdf") }, { label: "Word", icon: "word", fn: () => PR.noteExport("docx") }, { label: t("長圖"), icon: "image", fn: () => PR.noteExport("png") }, { label: t("網頁（一個 HTML 檔）"), icon: "globe", fn: () => PR.noteExport("html") }, { label: t("Markdown（含圖片）"), icon: "archive", fn: () => PR.noteExport("zip") }];

  /* ---------- ?print=1：只排內容 ---------- */
  PR.notePrintView = async function (n) {
    const root = document.documentElement;
    root.dataset.theme = "light"; for (const k of Object.keys(root.dataset)) if (k !== "theme") delete root.dataset[k];  // 不要底圖、不要換過的風格：白紙黑字
    root.classList.add("np-root"); document.body.className = "np-print";
    const box = PR.el("main", { class: "np-sheet" }), a = PR.bannerAttrs ? PR.bannerAttrs(n.banner, PR.imageUrl) : null, ps = PR.pagesSplit(n.body || "");
    box.innerHTML = (a ? '<div class="np-banner ' + a.cls + '" style="' + a.style + '"></div>' : "") + '<h1 class="np-title">' + PR.esc(n.title || "") + "</h1>";
    ps.forEach((p, i) => { const s = PR.el("section", { class: "np-pg" }, ps.length > 1 ? '<h2 class="np-pt">' + PR.esc(PR.pageName(p, i)) + "</h2>" : ""), e = PR.el("div"); s.append(e); box.append(s); PR.blockEditor(e, { value: p.md, readonly: true }); });
    document.body.innerHTML = ""; document.body.append(box);
    document.title = n.title || t("未命名筆記");
    await Promise.all(Array.from(box.querySelectorAll("img")).map((im) => { im.loading = "eager"; return im.decode ? im.decode().catch(() => {}) : null; }));
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    await new Promise((r) => setTimeout(r, 350));  // 圖照比例重排、流程圖畫好
    PR.printReady = box.scrollHeight;
    if (/[?&]go=1/.test(location.search)) setTimeout(() => window.print(), 200);
  };
})(window.PR);
