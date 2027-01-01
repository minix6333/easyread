/* 一份筆記好幾頁（資料格式見 common/notepages.js）：標題下面一排分頁，頁和頁可以左右並排著寫，也可以接成一長條。
   - 分頁：點了換頁（⌥⌘← →、Ctrl+PageUp／PageDown）、拖著換順序、點兩下改名、右鍵開選單；最後一顆「＋」加一頁。只有一頁時這一排不出現。
   - 看法：一頁、並排（兩頁各自捲，中間的線可以拖）、連續（每頁一張紙，往下接）；「一覽」是全部頁面的縮圖。
   - 編輯器的選單多了「移到別頁」「從這裡拆成新的一頁」。
   PR.notePages = { mount(host, md, base, onChange), value(), load(md), pages, cur, go(i), add(…), view(v), overview() }；note/app.js 用它開編輯器，
   PR.note.ed 永遠是正在寫的那一頁的編輯器（換了會發 "ed"），所以面板、尋找、AI 都是對著那一頁。 */
(function (PR) {
  "use strict";
  const t = PR.t, ic = (n) => PR.icon(n, "sm"), $ = PR.$, id = (location.pathname.match(/\/note\/([^/?#]+)/) || [])[1] || "";
  const saved = (PR.ls.get("foli-note-pages", {}) || {})[id] || {};
  const keep = () => { const all = PR.ls.get("foli-note-pages", {}) || {}; all[id] = { cur: N.cur, view: N.mode, other: N.other, split: N.split, folds: saved.folds || {} }; const ks = Object.keys(all); if (ks.length > 80) delete all[ks[0]]; PR.ls.set("foli-note-pages", all); };
  let seq = 0;
  const key = () => "p" + ++seq;
  const N = (PR.notePages = { pages: [], cur: 0, other: 1, mode: "one", split: 0.5 });
  let host, base, onChange, strip, panes = [], io = null;
  const save = () => { onChange(N.value()); paintStrip(); };
  N.value = () => { panes.forEach((p) => { if (p.ed && p.page) p.page.md = p.ed.getValue(); }); return PR.pagesJoin(N.pages); };

  /* ---------- 編輯器 ---------- */
  function makeEd(page, el) {
    const fk = () => (page.title || "") + "#" + N.pages.indexOf(page);
    const ed = PR.blockEditor(el, Object.assign({}, base, {
      value: page.md,
      onChange: (md) => { page.md = md; save(); },  // 不能用「和 page.md 一樣就不存」來省：value() 會先把 page.md 對到最新，那樣剛打的字就漏存了。有沒有變由 app.js 比（和上次存的整份比）
      pages: () => N.pages.map((p, i) => ({ label: i + 1 + " · " + PR.pageName(p, i), current: p === page, take: (md) => { put(p, md); PR.toast(t("已移到「{t}」", { t: PR.esc(PR.pageName(p, i)) }), { label: t("前往"), fn: () => N.go(i) }, 4000); } })),
      splitPage: (md) => { const i = N.pages.indexOf(page), m = /^#{1,3}\s+(.+)$/.exec(md.split("\n")[0]); N.add(i + 1, { title: "", md }, true); if (m) paintStrip(); },
      folds: { get: () => (saved.folds || {})[fk()] || [], set: (l) => { saved.folds = saved.folds || {}; if (l.length) saved.folds[fk()] = l; else delete saved.folds[fk()]; keep(); } },
    }));
    return ed;
  }
  /* 一頁的後面接上一段：那一頁開著就請它的編輯器接，沒開就直接加在文字後面 */
  function put(page, md) { const p = panes.find((x) => x.page === page && x.ed); if (p) p.ed.insert(md); else { page.md = (page.md.trim() ? page.md.replace(/\n+$/, "") + "\n\n" : "") + md; save(); } }
  const setActive = (p) => { if (!p || !p.ed) return; N.pane = p; const i = N.pages.indexOf(p.page); panes.forEach((x) => x.el.classList.toggle("act", x === p)); if (N.mode !== "one" && i !== N.cur && i >= 0) { N.cur = i; keep(); paintStrip(); } if (PR.note && PR.note.ed !== p.ed) { PR.note.ed = PR.note.st.ed = PR.noteEd = p.ed; PR.note.fire("ed", p.ed); } };

  /* ---------- 畫版面 ---------- */
  function head(page) {
    const i = N.pages.indexOf(page);
    return '<header class="pg-h"><b>' + (i + 1) + '</b><input class="pg-name" spellcheck="false" value="' + PR.esc(page.title || "") + '" placeholder="' + PR.esc(PR.pageName({ title: "", md: page.md }, i)) + '">' + (N.mode === "two" ? '<button type="button" class="hv" data-pg="pick" title="' + t("更換頁面") + '">' + ic("chevron") + "</button>" : "") + '<button type="button" class="hv" data-pg="more" title="' + t("更多") + '">' + ic("more") + "</button></header>";
  }
  function mountPane(page, lazy) {
    const el = PR.el("section", { class: "pg-pane" }, (N.mode === "one" ? "" : head(page)) + '<div class="pg-ed"></div>'), p = { el, page, ed: null };
    p.open = () => { if (p.ed) return p.ed; el.classList.remove("wait"); p.ed = makeEd(page, el.querySelector(".pg-ed")); p.ed.on("ai", (r) => { setActive(p); if (base.onAi) base.onAi(r); }); p.ed.on("edge", () => { const k = panes.indexOf(p); if (N.mode === "all" && k > 0) { const q = panes[k - 1]; q.open().focus("end"); } else if (base.onEdge) base.onEdge(); }); if (PR.note && PR.note.fire) PR.note.fire("mount", p.ed); return p.ed; };
    if (!lazy) p.open(); else { el.classList.add("wait"); el.style.minHeight = Math.min(900, 120 + page.md.split("\n").length * 22) + "px"; }
    const act = () => setActive(p);
    el.addEventListener("focusin", act); el.addEventListener("mousedown", () => { p.open(); act(); }, true);
    const nm = el.querySelector(".pg-name");
    if (nm) { nm.addEventListener("input", () => { page.title = nm.value.trim(); save(); }); nm.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); p.open().focus("start"); } }); }
    return p;
  }
  function layout(dir) {
    panes.forEach((p) => { if (p.ed) { p.page.md = p.ed.getValue(); p.ed.destroy(); } });
    if (io) io.disconnect();
    host.innerHTML = "";
    const n = N.pages.length;
    N.cur = Math.max(0, Math.min(n - 1, N.cur));
    if (n < 2) N.mode = "one";
    const m = N.mode, body = document.body;
    body.classList.toggle("pg-two", m === "two"); body.classList.toggle("pg-all", m === "all"); body.classList.toggle("pg-many", n > 1);
    if (m === "two") {
      if (N.other === N.cur || N.other >= n || N.other < 0) N.other = N.cur < n - 1 ? N.cur + 1 : N.cur - 1;
      const pair = [N.cur, N.other];
      panes = pair.map((i) => mountPane(N.pages[i]));
      const box = PR.el("div", { class: "pg-panes" });
      box.style.setProperty("--sp", (N.split * 100).toFixed(2) + "%");
      const bar = PR.el("i", { class: "pg-div" });
      box.append(panes[0].el, bar, panes[1].el); host.append(box);
      bar.addEventListener("pointerdown", (e) => { e.preventDefault(); bar.setPointerCapture(e.pointerId); const r = box.getBoundingClientRect(), mv = (ev) => { let k = Math.max(0.22, Math.min(0.78, (ev.clientX - r.left) / r.width)); if (Math.abs(k - 0.5) < 0.015) k = 0.5; N.split = k; box.style.setProperty("--sp", (k * 100).toFixed(2) + "%"); }, up = () => { bar.removeEventListener("pointermove", mv); bar.removeEventListener("pointerup", up); keep(); }; bar.addEventListener("pointermove", mv); bar.addEventListener("pointerup", up); });
      bar.addEventListener("dblclick", () => { N.split = 0.5; box.style.setProperty("--sp", "50%"); keep(); });
    } else if (m === "all") {
      panes = N.pages.map((p, i) => mountPane(p, n > 5 && Math.abs(i - N.cur) > 1));
      panes.forEach((p) => host.append(p.el));
      io = new IntersectionObserver((es) => es.forEach((e) => { const p = panes.find((x) => x.el === e.target); if (!p) return; if (e.isIntersecting && !p.ed) { p.open(); p.el.style.minHeight = ""; } }), { rootMargin: "900px 0px" });
      panes.forEach((p) => io.observe(p.el));
    } else {
      panes = [mountPane(N.pages[N.cur])];
      host.append(panes[0].el);
      if (dir && panes[0].el.animate && !matchMedia("(prefers-reduced-motion: reduce)").matches) panes[0].el.animate([{ opacity: 0, transform: "translateX(" + dir * 46 + "px)" }, { opacity: 1, transform: "none" }], { duration: 320, easing: "cubic-bezier(.22,1,.3,1)" });
    }
    const foot = PR.el("button", { type: "button", class: "pg-new" }, ic("plus") + "<span>" + t("新增頁面") + "</span>");
    foot.addEventListener("click", () => N.add(m === "all" ? n : N.cur + 1, null, true));
    host.append(foot);
    setActive(m === "all" ? panes[N.cur] : panes[0]);
    paintStrip(); keep();
  }

  /* ---------- 上面那一排 ---------- */
  function paintStrip() {
    if (!strip) return;
    const n = N.pages.length;
    strip.hidden = n < 2;
    if (n < 2) { strip.dataset.k = ""; strip.innerHTML = ""; return; }
    const k = N.pages.map((p, i) => PR.pageName(p, i)).join("\u0001") + "|" + N.cur + "|" + N.other + "|" + N.mode;
    if (strip.dataset.k === k || strip.querySelector("input")) return;
    strip.dataset.k = k;
    const keepX = strip.querySelector(".pg-ts") ? strip.querySelector(".pg-ts").scrollLeft : 0;
    strip.innerHTML = '<div class="pg-ts" role="tablist">' + N.pages.map((p, i) => '<button type="button" role="tab" class="pg-t' + (i === N.cur ? " on" : N.mode === "two" && i === N.other ? " on2" : "") + '" data-i="' + i + '"><b>' + (i + 1) + "</b><span>" + PR.esc(PR.pageName(p, i)) + "</span></button>").join("") + '<button type="button" class="pg-add" data-pg="add" title="' + t("新增頁面") + '">' + ic("plus") + '</button></div><div class="pg-v"><button type="button" data-pg="grid" title="' + t("全部頁面一覽") + '">' + ic("grid") + "</button>" +
      [["one", "page", t("逐頁檢視")], ["two", "cols2", t("兩頁並排")], ["all", "rows", t("合併為長圖")]].map(([v, icn, tip]) => '<button type="button" data-view="' + v + '" class="' + (N.mode === v ? "on" : "") + '" title="' + tip + '">' + ic(PR.hasIcon(icn) ? icn : "doc") + "</button>").join("") + "</div>";
    const ts = strip.querySelector(".pg-ts"), on = ts.querySelector(".on");
    ts.scrollLeft = keepX;
    if (on && (on.offsetLeft < ts.scrollLeft || on.offsetLeft + on.offsetWidth > ts.scrollLeft + ts.clientWidth)) ts.scrollTo({ left: on.offsetLeft - 60, behavior: "smooth" });
  }
  function rename(i) {
    const b = strip.querySelector('.pg-t[data-i="' + i + '"] span'); if (!b) return;
    const p = N.pages[i], inp = PR.el("input", { class: "pg-in", spellcheck: "false" });
    inp.value = p.title || PR.pageName(p, i); b.replaceWith(inp); inp.style.width = Math.max(70, inp.value.length * 14) + "px"; inp.focus(); inp.select();
    let done = false;
    const end = (ok) => { if (done) return; done = true; if (ok) p.title = inp.value.trim(); inp.remove(); strip.dataset.k = ""; paintStrip(); if (ok) save(); if (N.mode !== "one") { const h = panes.find((x) => x.page === p); if (h && h.el.querySelector(".pg-name")) h.el.querySelector(".pg-name").value = p.title; } };
    inp.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter" && !e.isComposing) end(true); else if (e.key === "Escape") end(false); });
    inp.addEventListener("blur", () => end(true));
  }
  function menu(i, at) {
    const p = N.pages[i], n = N.pages.length;
    PR.menu(at, [
      { label: t("改名"), icon: PR.hasIcon("rename") ? "rename" : "edit", fn: () => { if (strip.hidden) return; rename(i); } },
      { label: t("在右邊並排打開"), icon: "cols2", disabled: n < 2, fn: () => { if (i === N.cur) { N.other = i; N.cur = i > 0 ? i - 1 : i + 1; } else N.other = i; N.mode = "two"; layout(); } },
      { label: t("複製一份"), icon: PR.hasIcon("duplicate") ? "duplicate" : "copy", fn: () => { N.value(); N.add(i + 1, { title: p.title ? p.title + " " + t("副本") : "", md: p.md }, true); } },
      { label: t("往左移"), icon: "back", disabled: i === 0, fn: () => move(i, i - 1) }, { label: t("往右移"), icon: "next", disabled: i === n - 1, fn: () => move(i, i + 1) },
      { label: t("與下一頁合併"), icon: PR.hasIcon("merge") ? "merge" : "layers", disabled: i === n - 1, fn: () => { N.value(); const q = N.pages[i + 1]; const h = q.title ? "## " + q.title + "\n\n" : ""; p.md = (p.md.trim() ? p.md + "\n\n" : "") + h + q.md; N.pages.splice(i + 1, 1); N.cur = i; layout(); save(); } },
      base.moveOut ? { label: t("移成新筆記"), icon: PR.hasIcon("newdoc") ? "newdoc" : "notes", disabled: n < 2, fn: async () => { N.value(); if (await base.moveOut((p.title ? "# " + p.title + "\n\n" : "") + p.md)) drop(i, true); } } : null, "-",
      { label: t("刪除此頁"), icon: "trash", danger: true, disabled: n < 2, fn: () => drop(i) },
    ].filter(Boolean));
  }
  function move(from, to) { N.value(); const cur = N.pages[N.cur], oth = N.pages[N.other]; N.pages.splice(to, 0, N.pages.splice(from, 1)[0]); N.cur = N.pages.indexOf(cur); N.other = Math.max(0, N.pages.indexOf(oth)); if (N.mode === "all") layout(); else { strip.dataset.k = ""; paintStrip(); } save(); keep(); }
  function drop(i, quiet) {
    N.value();
    const p = N.pages[i], was = { cur: N.cur };
    N.pages.splice(i, 1);
    if (N.cur >= i && N.cur > 0) N.cur--;
    layout(-1); save();
    if (!quiet) PR.toast(t("已刪除「{t}」", { t: PR.esc(PR.pageName(p, i)) }), { label: t("復原"), fn: () => { N.value(); N.pages.splice(i, 0, p); N.cur = was.cur; layout(); save(); } }, 8000);
  }
  function wireStrip() {
    let dragT = null;
    strip.addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b || dragT) return;
      if (b.dataset.i != null) return N.go(+b.dataset.i, e.altKey || e.metaKey || e.ctrlKey);
      if (b.dataset.view) return N.view(b.dataset.view);
      if (b.dataset.pg === "add") return N.add(N.cur + 1, null, true);
      if (b.dataset.pg === "grid") return N.overview();
    });
    strip.addEventListener("dblclick", (e) => { const b = e.target.closest(".pg-t"); if (b) { e.preventDefault(); rename(+b.dataset.i); } });
    strip.addEventListener("contextmenu", (e) => { const b = e.target.closest(".pg-t"); if (b) { e.preventDefault(); menu(+b.dataset.i, { x: e.clientX, y: e.clientY }); } });
    strip.addEventListener("pointerdown", (e) => {
      const b = e.target.closest(".pg-t"); if (!b || e.button !== 0 || e.target.closest("input")) return;
      const from = +b.dataset.i, all = Array.from(strip.querySelectorAll(".pg-t")), R = all.map((x) => x.getBoundingClientRect()), w = R[from].width + 4; let on = false, to = from;
      const mv = (ev) => {
        const d = ev.clientX - e.clientX;
        if (!on) { if (Math.abs(d) < 6) return; on = true; dragT = b; b.classList.add("drag"); try { b.setPointerCapture(e.pointerId); } catch (x) { /* 合成的事件 */ } }
        b.style.transform = "translateX(" + d + "px)";
        const c = R[from].left + R[from].width / 2 + d; to = R.filter((r, i) => i !== from && r.left + r.width / 2 < c).length;
        all.forEach((x, i) => { if (i !== from) x.style.transform = "translateX(" + (i > from && i <= to ? -w : i < from && i >= to ? w : 0) + "px)"; });
      };
      const up = () => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); if (!on) return; all.forEach((x) => { x.style.transition = "none"; x.style.transform = ""; }); b.classList.remove("drag"); setTimeout(() => { dragT = null; }, 0); if (to !== from) move(from, to); };
      addEventListener("pointermove", mv); addEventListener("pointerup", up);
    });
    host.addEventListener("click", (e) => {
      const b = e.target.closest(".pg-h [data-pg]"); if (!b) return;
      const p = panes.find((x) => x.el.contains(b)), i = N.pages.indexOf(p.page);
      if (b.dataset.pg === "more") return menu(i, b);
      if (b.dataset.pg === "pick") return PR.menu(b, N.pages.map((q, k) => ({ label: k + 1 + " · " + PR.pageName(q, k), checked: k === i, disabled: panes.some((x) => x.page === q) && k !== i, fn: () => { N.value(); if (panes.indexOf(p) === 0) N.cur = k; else N.other = k; layout(); } })));
    });
  }

  /* ---------- 對外 ---------- */
  N.go = function (i, side) {
    if (i < 0 || i >= N.pages.length) return;
    if (side && N.pages.length > 1) { if (i === N.cur) return; N.other = i; N.mode = "two"; return layout(); }
    if (N.mode === "all") { N.cur = i; const p = panes[i]; p.open(); p.el.style.minHeight = ""; setActive(p); paintStrip(); keep(); p.el.scrollIntoView({ block: "start", behavior: "smooth" }); return; }
    if (N.mode === "two") { if (i === N.other) { const p = panes[1]; p.el.classList.remove("ping"); void p.el.offsetWidth; p.el.classList.add("ping"); return setActive(p); } const right = N.pane === panes[1]; N.value(); if (right) N.other = i; else N.cur = i; return layout(); }
    if (i === N.cur) return;
    const dir = i > N.cur ? 1 : -1;
    N.value(); N.cur = i; layout(dir);
    const top = strip.getBoundingClientRect().top; if (top < 0) scrollTo({ top: Math.max(0, scrollY + top - 60) });
  };
  N.add = function (at, page, open) {
    N.value();
    const p = page || { title: "", md: "" };
    N.pages.splice(at == null ? N.pages.length : at, 0, p);
    if (N.mode === "two") N.other = N.pages.indexOf(p);
    if (open && N.mode !== "two") N.cur = N.pages.indexOf(p);
    layout(1); save();
    if (open) { const q = panes.find((x) => x.page === p); if (q) { q.open(); if (N.mode === "all") q.el.scrollIntoView({ block: "start" }); if (!p.md) q.ed.focus("start"); setActive(q); } }
    if (N.pages.length === 2 && !page) paintStrip();
    return p;
  };
  N.view = function (v) { if (N.pages.length < 2 && v !== "one") { N.mode = v; N.add(1, null, true); return; } if (N.mode === v) return; N.value(); N.mode = v; layout(); };
  N.byHeading = function () { const v = N.value(), ps = N.pages.length === 1 ? PR.pagesByHeading(v) : null; if (!ps) return PR.toast(t("至少需要兩個同級標題")); const old = N.pages; N.pages = ps; N.cur = 0; layout(1); save(); PR.toast(t("已分為 {n} 頁", { n: ps.length }), { label: t("復原"), fn: () => { N.pages = old; N.cur = 0; layout(); save(); } }, 8000); };
  N.load = function (md) { N.pages = PR.pagesSplit(md); layout(); save(); };
  N.mergeAll = () => { const v = N.value(), old = N.pages; N.pages = [{ title: "", md: old.map((p, i) => "# " + PR.pageName(p, i) + "\n\n" + p.md).join("\n\n") }]; N.cur = 0; N.mode = "one"; layout(); save(); PR.toast(t("已合併為一頁"), { label: t("復原"), fn: () => N.load(v) }, 8000); };
  /* 全部頁面的縮圖：點了打開、拖著換順序 */
  N.overview = function () {
    N.value();
    const box = PR.el("div", { class: "pg-ov", role: "dialog", "aria-label": t("全部頁面一覽") });
    document.body.append(box);
    const close = () => { document.removeEventListener("keydown", kd, true); box.classList.remove("open"); setTimeout(() => box.remove(), 240); };
    const paint = () => {
      box.innerHTML = '<div class="po-g">' + N.pages.map((p, i) => '<div class="po-c' + (i === N.cur ? " on" : "") + '" data-i="' + i + '" style="--i:' + i + '"><div class="po-p"><div class="po-in"></div></div><b>' + (i + 1) + "</b><span>" + PR.esc(PR.pageName(p, i)) + "</span></div>").join("") + '<button type="button" class="po-c add"><div class="po-p">' + ic("plus") + "</div><span>" + t("新增頁面") + "</span></button></div>";
      box.querySelectorAll(".po-c:not(.add)").forEach((c, i) => { PR.blockEditor(c.querySelector(".po-in"), Object.assign({}, base, { value: N.pages[i].md, readonly: true })); });
    };
    const kd = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); close(); } };
    document.addEventListener("keydown", kd, true);
    let moved = false;
    box.addEventListener("click", (e) => { if (moved) return; const c = e.target.closest(".po-c"); if (!c) return close(); if (c.classList.contains("add")) { close(); return void N.add(N.pages.length, null, true); } const i = +c.dataset.i; close(); if (N.mode === "one" && i === N.cur) return; N.go(i); });
    box.addEventListener("pointerdown", (e) => {
      const c = e.target.closest(".po-c:not(.add)"); if (!c || e.button !== 0) return;
      const from = +c.dataset.i; let on = false, to = from;
      const mv = (ev) => { if (!on) { if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 7) return; on = moved = true; c.classList.add("drag"); } c.style.transform = "translate(" + (ev.clientX - e.clientX) + "px," + (ev.clientY - e.clientY) + "px)"; box.querySelectorAll(".po-c.into").forEach((x) => x.classList.remove("into", "af")); const o = document.elementsFromPoint(ev.clientX, ev.clientY).map((x) => x.closest && x.closest(".po-c:not(.add)")).find((x) => x && x !== c); if (o) { const r = o.getBoundingClientRect(), af = ev.clientX > r.left + r.width / 2; o.classList.add("into"); o.classList.toggle("af", af); to = +o.dataset.i + (af ? 1 : 0); if (to > from) to--; } };
      const up = () => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); if (!on) return; setTimeout(() => { moved = false; }, 0); if (to !== from) move(from, to); paint(); };
      addEventListener("pointermove", mv); addEventListener("pointerup", up);
    });
    paint(); requestAnimationFrame(() => box.classList.add("open"));
  };
  N.mount = function (el, md, opts, change) {
    host = el; base = opts; onChange = change;
    strip = PR.el("div", { class: "pg-strip", id: "pgStrip" });
    host.before(strip);
    N.pages = PR.pagesSplit(md);
    const want = +((location.hash.match(/p=(\d+)/) || [])[1] || 0);
    N.cur = want ? want - 1 : saved.cur || 0; N.other = saved.other == null ? 1 : saved.other; N.split = saved.split || 0.5; N.mode = N.pages.length > 1 && ["one", "two", "all"].includes(saved.view) ? saved.view : "one";
    layout(); wireStrip();
    return N;
  };
  document.addEventListener("keydown", (e) => {
    if (!host || N.pages.length < 2 || document.querySelector(".bd, .pg-ov, .sl")) return;
    const d = e.altKey && (e.metaKey || e.ctrlKey) && !e.shiftKey && /^Arrow(Left|Right)$/.test(e.key) ? (e.key === "ArrowRight" ? 1 : -1) : e.ctrlKey && !e.altKey && !e.metaKey && /^Page(Up|Down)$/.test(e.key) ? (e.key === "PageDown" ? 1 : -1) : 0;
    if (!d) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const was = N.pane && N.pane.ed && N.pane.ed.isEditing();
    N.go((N.cur + d + N.pages.length) % N.pages.length);
    if (was && N.mode === "one") panes[0].ed.focus("start");
  }, true);
})(window.PR);
