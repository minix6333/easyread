/* 把筆記放映成投影片（更多選單、⌘⇧P）：每一頁、每個大標題（# ##）、每條分隔線都是新的一張；放不下會自己縮小。
   → 空白鍵 下一步、← 上一步、S 一塊一塊出來、B 全黑、O 一覽、N 講稿（標題是「講稿」的收合框，不會出現在投影片上）、Esc 離開；滑鼠移到最下面有控制列。
   PR.slidesFrom(md, 標題) → [{title, md}] 是純函式（tests/test_slides.cjs）。 */
(function (PR) {
  "use strict";
  PR.slidesFrom = function (md, title) {
    const out = title ? [{ cover: true, title, md: "" }] : [];
    PR.pagesSplit(md).forEach((p, i, all) => {
      let cur = [], solid = false;
      let say = ""; const flush = () => { if (cur.length) out.push(Object.assign({ md: PR.blocksSerialize(cur) }, say ? { say } : {})); cur = []; solid = false; say = ""; };
      if (all.length > 1 && p.title) cur.push({ type: "heading", level: 1, text: p.title });
      for (const b of PR.blocksParse(p.md)) {
        if (b.type === "divider") { flush(); continue; }
        if (b.type === "auto") continue;
        const sp = b.type === "callout" && b.kind === "toggle" && /^(?:講稿|讲稿|speaker notes)\s*(?:\n([\s\S]*))?$/i.exec(b.text || ""); if (sp) { say = (say ? say + "\n" : "") + (sp[1] || "").trim(); continue; }  // i18n-ok 比對
        if (b.type === "heading" && b.level < 3 && solid) flush();  // 大標題後面緊接著副標題：同一張
        cur.push(b);
        if (b.type !== "heading") solid = true;
      }
      flush();
    });
    return out;
  };
  if (typeof document === "undefined" || !document.body || !PR.el) return;
  const t = PR.t, ic = (n) => PR.icon(n, "sm");
  PR.presentNote = function (from) {
    const n = PR.note.st.note, S = PR.slidesFrom(PR.notePages.value(), n.title || t("未命名筆記"));
    if (S.length < 2) return PR.toast(t("沒有可放映的內容"));
    const box = PR.el("div", { class: "sl", role: "dialog", "aria-label": t("放映"), tabindex: "-1" }, '<div class="sl-stage"></div><div class="sl-bar"><button type="button" data-s="prev">' + ic("back") + '</button><span class="sl-n"></span><button type="button" data-s="next">' + ic("next") + '</button><i class="sl-p"><i></i></i><time>0:00</time><button type="button" data-s="step" title="' + t("逐段顯示（S）") + '">' + ic("listplus") + '</button><button type="button" data-s="say" hidden title="' + t("講稿（N）") + '">' + ic("notepen") + '</button><button type="button" data-s="over" title="' + t("一覽（O）") + '">' + ic("grid") + '</button><button type="button" data-s="x" title="' + t("離開（Esc）") + '">' + ic("x") + "</button></div>");
    document.body.append(box);
    const stage = box.querySelector(".sl-stage"), t0 = Date.now(), W = 1180, H = 664;
    let i = 0, step = false, shown = 0, over = false, idle = 0;
    const make = (s, k) => {
      const el = PR.el("section", { class: "sl-s" + (s.cover ? " cover" : "") });
      if (s.cover) { const a = PR.bannerAttrs ? PR.bannerAttrs(n.banner, PR.imageUrl) : null; el.innerHTML = '<div class="sl-cv ' + (a ? a.cls : "") + '"' + (a && a.style ? ' style="' + a.style + '"' : "") + '></div><div class="sl-ct">' + (n.icon || n.color ? PR.tintIcon(n.icon, n.color, "notes") : "") + "<h1>" + PR.esc(s.title) + "</h1><p>" + PR.esc(new Date().toLocaleDateString(PR.lang === "en" ? "en" : "zh-TW", { year: "numeric", month: "long", day: "numeric" })) + "</p></div>"; }
      else { el.innerHTML = '<div class="sl-in"></div>'; PR.blockEditor(el.firstChild, { value: s.md, readonly: true }); }
      return el;
    };
    const fit = (el) => { const inn = el.querySelector(".sl-in"); if (!inn) return; inn.style.zoom = 1; const h = inn.scrollHeight, k = Math.max(0.5, Math.min(1.35, (H - 96) / h)); inn.style.zoom = k; el.classList.toggle("tall", h * k > H - 90); };
    /* 一張放不下（要縮到六成以下才擠得進去）：從塞滿的地方切成兩張，標題帶到下一張 */
    function split(s) {
      if (s.cover) return [s];
      const el = make(s); el.style.visibility = "hidden"; stage.append(el);
      const inn = el.querySelector(".sl-in"), bs = blocks(el), src = PR.blocksParse(s.md), room = (H - 96) / 0.68;
      let cut = -1;
      if (inn.scrollHeight > room && bs.length > 1 && bs.length === src.length) { const top = inn.getBoundingClientRect().top, k = stage.getBoundingClientRect().width / W || 1; for (let j = 1; j < bs.length; j++) { if ((bs[j].getBoundingClientRect().bottom - top) / k > room) { cut = j; break; } } while (cut > 1 && src[cut - 1].type === "heading") cut--; if (cut === 1 && src[0].type === "heading") cut = src.length > 2 ? 2 : -1; }
      el.remove();
      if (cut < 1 || cut >= src.length) return [s];
      const h = src[0].type === "heading" ? [src[0]] : [], rest = src.slice(cut);
      return [{ md: PR.blocksSerialize(src.slice(0, cut)) }].concat(split({ md: PR.blocksSerialize(rest[0].type === "heading" ? rest : h.concat(rest)) }));
    }
    const scale = () => { const k = Math.min(innerWidth / W, innerHeight / H); stage.style.transform = "translate(-50%,-50%) scale(" + k + ")"; };
    const blocks = (el) => Array.from(el.querySelectorAll(".sl-in > .bk > .bk-list > .bk-b, .sl-in > .bk-list > .bk-b"));
    function paint(dir) {
      const old = stage.querySelector(".sl-s:not(.out)"), el = make(S[i], i);
      stage.append(el); fit(el); setTimeout(() => el.isConnected && fit(el), 260);
      const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (old) { old.classList.add("out"); if (calm || !dir) old.remove(); else old.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateX(" + -dir * 60 + "px) scale(.985)" }], { duration: 260, easing: "cubic-bezier(.4,0,1,1)", fill: "forwards" }).onfinish = () => old.remove(); }
      if (!calm) { if (dir) el.animate([{ opacity: 0, transform: "translateX(" + dir * 70 + "px)" }, { opacity: 1, transform: "none" }], { duration: 420, easing: "cubic-bezier(.22,1,.3,1)" }); if (!step) blocks(el).slice(0, 14).forEach((b, k) => b.animate([{ opacity: 0, translate: "0 12px" }, { opacity: 1, translate: "0 0" }], { duration: 380, delay: 60 + k * 45, fill: "backwards", easing: "cubic-bezier(.22,1,.3,1)" })); }
      shown = step ? (dir < 0 ? 1e4 : 1) : 1e4; reveal(el);
      sayNow(); box.querySelector(".sl-n").textContent = i + 1 + " / " + S.length; box.querySelector(".sl-p i").style.width = (i + 1) / S.length * 100 + "%";
    }
    const reveal = (el, pop) => blocks(el).forEach((b, k) => { const on = k < shown; if (on && b.classList.contains("sl-h") && pop) b.animate([{ opacity: 0, translate: "0 16px" }, { opacity: 1, translate: "0 0" }], { duration: 340, easing: "cubic-bezier(.22,1,.3,1)" }); b.classList.toggle("sl-h", !on); });
    const go = (d) => { const el = stage.querySelector(".sl-s:not(.out)"); if (d > 0 && step && shown < blocks(el).length) { shown++; return reveal(el, true); } const j = i + d; if (j < 0 || j >= S.length) { box.classList.remove("nudge"); void box.offsetWidth; box.classList.add("nudge"); return; } i = j; paint(d); };
    const overview = (on) => { over = on; const o = box.querySelector(".sl-ov"); if (o) o.remove(); if (!on) return; const g = PR.el("div", { class: "sl-ov" }); S.forEach((s, k) => { const c = PR.el("button", { type: "button", class: "sl-oc" + (k === i ? " on" : ""), "data-k": k }), w = PR.el("div", { class: "sl-ow" }); const e = make(s, k); w.append(e); c.append(w, PR.el("b", {}, String(k + 1))); g.append(c); }); box.append(g); g.querySelectorAll(".sl-s").forEach(fit); };
    let leaving = false;
    const keys = () => { try { const nv = (window.frameElement ? window.parent : window).navigator; return nv.keyboard && nv.keyboard.lock ? nv.keyboard : null; } catch (e) { return null; } };  // 筆記在外殼的 iframe 裡：鍵盤鎖要跟最外面那一層要
    const fs = () => { if (!document.fullscreenElement && !leaving) close(); };  // 系統先把全螢幕收掉了（按 Esc、按綠色鈕）
    const close = () => { if (leaving) return; leaving = true; clearInterval(tick); document.removeEventListener("fullscreenchange", fs); if (keys()) keys().unlock(); document.removeEventListener("keydown", kd, true); removeEventListener("resize", scale); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); box.classList.remove("open"); setTimeout(() => box.remove(), 260); };
    const kd = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key; e.preventDefault(); e.stopImmediatePropagation();
      if (k === "Escape") { if (over) return overview(false); if (box.classList.contains("black")) return box.classList.remove("black"); return close(); }
      if (k === "ArrowRight" || k === "ArrowDown" || k === " " || k === "PageDown" || k === "Enter") go(1); else if (k === "ArrowLeft" || k === "ArrowUp" || k === "PageUp" || k === "Backspace") go(-1); else if (k === "Home") { i = 0; paint(-1); } else if (k === "End") { i = S.length - 1; paint(1); } else if (/^[bB.]$/.test(k)) box.classList.toggle("black"); else if (/^[oO]$/.test(k)) overview(!over); else if (/^[sS]$/.test(k)) toggleStep(); else if (/^[nN]$/.test(k)) toggleSay();
    };
    /* 講稿：底下一條，只有自己看得到的時候開（投影到大螢幕時按 N 收起來） */
    let saying = false; const sayNow = () => { const b = box.querySelector('[data-s="say"]'), has = S.some((x) => x.say); b.hidden = !has; b.classList.toggle("on", saying); let e = box.querySelector(".sl-say"); if (!saying) { if (e) e.remove(); return; } if (!e) { e = PR.el("div", { class: "sl-say" }); box.append(e); } e.innerHTML = PR.md(S[i].say || ""); e.hidden = !S[i].say; };
    const toggleSay = () => { if (!S.some((x) => x.say)) return; saying = !saying; sayNow(); };
    const toggleStep = () => { step = !step; box.querySelector('[data-s="step"]').classList.toggle("on", step); shown = step ? 1 : 1e4; reveal(stage.querySelector(".sl-s:not(.out)")); };
    box.addEventListener("click", (e) => { const b = e.target.closest("[data-s]"), c = e.target.closest(".sl-oc"); if (c) { const k = +c.dataset.k, d = Math.sign(k - i); overview(false); i = k; return paint(d); } if (b) { const k = b.dataset.s; if (k === "prev") go(-1); else if (k === "next") go(1); else if (k === "say") toggleSay(); else if (k === "x") close(); else if (k === "over") overview(!over); else if (k === "step") toggleStep(); return; } if (!over && !e.target.closest(".fc, a, .sl-bar")) go(e.clientX < innerWidth * 0.28 ? -1 : 1); });
    box.addEventListener("mousemove", () => { box.classList.add("live"); clearTimeout(idle); idle = setTimeout(() => box.classList.remove("live"), 2200); });
    let wh = 0; box.addEventListener("wheel", (e) => { if (over || e.target.closest(".tall .sl-in")) return; if (Date.now() - wh < 420 || Math.abs(e.deltaY) < 12) return; wh = Date.now(); go(e.deltaY > 0 ? 1 : -1); }, { passive: true });
    const tick = setInterval(() => { const s = Math.floor((Date.now() - t0) / 1000); box.querySelector("time").textContent = Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); }, 1000);
    document.addEventListener("keydown", kd, true); addEventListener("resize", scale);
    scale(); { const all = S.flatMap(split); S.length = 0; S.push(...all); }
    if (from > 0 && PR.notePages.pages.length > 1) { let c = 0; const names = PR.notePages.pages.slice(0, from).map((p) => PR.slidesFrom(PR.pagesJoin([{ title: "", md: (p.title ? "# x\n\n" : "") + p.md }]), "").length); c = names.reduce((a, b) => a + b, 0); i = Math.min(S.length - 1, 1 + c); const nm = PR.pageName(PR.notePages.pages[from], from), j = S.findIndex((s) => s.md && s.md.split("\n")[0].includes(nm)); if (j > 0) i = j; }
    scale(); paint(0); requestAnimationFrame(() => box.classList.add("open")); box.focus();
    if (box.requestFullscreen) box.requestFullscreen().then(() => { document.addEventListener("fullscreenchange", fs); if (keys()) keys().lock(["Escape"]).catch(() => {}); }).catch(() => {});  // Esc 先給我們（關一覽、離開全黑），不要直接跳出全螢幕
    box._s = { get i() { return i; }, S, go, close };
    return box;
  };
})(typeof window !== "undefined" && window.PR ? window.PR : globalThis.PR || (globalThis.PR = {}));
