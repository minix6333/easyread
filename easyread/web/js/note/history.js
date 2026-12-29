/* 版本：這份筆記以前的樣子（notes.py 每十分鐘留一版、一次刪掉一大段時也留）。左邊挑時間，右邊看和現在差在哪裡——
   綠的是那之後加的、紅的是那之後刪的；可以整份還原，或只複製那一版。還原之前會先把現在的留一版，所以還原也反悔得了。 */
(function (PR) {
  "use strict";
  const t = PR.t, ic = (n) => PR.icon(n, "sm"), esc = PR.esc;
  const TEXTY = (b) => b.type === "p" || b.type === "heading" || b.type === "list" || b.type === "quote" || b.type === "callout";
  const cls = (b) => (b.type === "heading" ? "h h" + b.level : b.type === "list" ? "li " + b.kind : b.type);
  /* 兩份 Markdown → 一段一段的比對結果：{k: "="|"-"|"+"|"~", md, old} */
  function compare(a, b) {
    const parts = (md) => PR.pagesSplit(md).flatMap((p, i, all) => (all.length > 1 ? [{ type: "page", text: PR.pageName(p, i), md: "\u0000" + PR.pageName(p, i) }] : []).concat(PR.blocksParse(p.md).map((x) => Object.assign(x, { md: PR.blocksOne(x) }))));
    const A = parts(a), B = parts(b), ma = new Map(), d = PR.diffList(A.map((x) => x.md), B.map((x) => x.md)), out = [];
    A.concat(B).forEach((x) => ma.set(x.md, x));
    for (let i = 0; i < d.length; i++) {
      const [k, md] = d[i], x = ma.get(md);
      if (k === "-") {  // 刪掉的後面緊接著加的、又很像：當成改過的同一段
        const run = []; let j = i; while (j < d.length && d[j][0] === "-") run.push(d[j++][1]);
        const add = []; let m = j; while (m < d.length && d[m][0] === "+") add.push(d[m++][1]);
        const n = Math.max(run.length, add.length);
        for (let q = 0; q < n; q++) { const o = run[q], p = add[q], bo = o != null && ma.get(o), bp = p != null && ma.get(p); if (bo && bp && TEXTY(bo) && TEXTY(bp) && PR.diffLike(bo.text, bp.text) > 0.35) out.push({ k: "~", b: bp, old: bo }); else { if (bo) out.push({ k: "-", b: bo }); if (bp) out.push({ k: "+", b: bp }); } }
        i = m - 1; continue;
      }
      out.push({ k, b: x });
    }
    return out;
  }
  PR.noteCompare = compare;
  PR.openNoteHistory = async function () {
    const N = PR.note, now = PR.notePages.value();
    let items = [];
    try { items = (await PR.api(N.url + "/history")).items || []; } catch (e) { return PR.toast(esc(e.message)); }
    const box = PR.el("div", { class: "hs bk-keep", role: "dialog", "aria-label": t("版本") }, '<div class="hs-bg"></div><div class="hs-w"><aside><header><b>' + t("版本") + '</b><button type="button" data-h="keep" title="' + t("建立版本") + '">' + ic("markadd") + '</button></header><div class="hs-l"></div></aside><section><header><span class="hs-t"></span><span class="grow"></span><button type="button" data-h="only" class="on" title="' + t("收合未變更的段落") + '">' + ic("diff") + '</button><button type="button" data-h="copy" title="' + t("複製這一版的 Markdown") + '">' + ic("copy") + '</button><button type="button" data-h="back" class="ok">' + ic("restore") + t("還原此版本") + '</button><button type="button" data-h="x" title="' + t("關閉（Esc）") + '">' + ic("x") + '</button></header><div class="hs-b"></div></section></div>');
    document.body.append(box);
    const list = box.querySelector(".hs-l"), body = box.querySelector(".hs-b"), cache = {};
    let cur = null, only = true;
    const day = (iso) => { const d = new Date(iso), n = new Date(), k = Math.round((new Date(n.getFullYear(), n.getMonth(), n.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5); return k === 0 ? t("今天") : k === 1 ? t("昨天") : d.getMonth() + 1 + "/" + d.getDate(); };
    const clock = (iso) => { const d = new Date(iso); return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); };
    const len = now.replace(/\s/g, "").length;
    const paintList = () => { let last = ""; list.innerHTML = items.map((v) => { const d = day(v.time), h = d !== last ? '<div class="hs-d">' + d + "</div>" : "", k = v.chars - len; last = d; return h + '<button type="button" data-v="' + v.id + '" class="' + (cur === v.id ? "on" : "") + '"><b>' + clock(v.time) + '</b><em class="' + (k > 0 ? "up" : k < 0 ? "dn" : "") + '">' + (k > 0 ? "+" + k : k || "±0") + "</em><small>" + esc(v.preview) + "</small></button>"; }).join("") || '<p class="hint">' + t("沒有歷史版本。編輯時每十分鐘自動儲存一版。") + "</p>"; };
    async function show(id) {
      cur = id; paintList();
      const v = items.find((x) => x.id === id);
      if (!(id in cache)) { try { cache[id] = (await PR.api(N.url + "/history/" + id)).body; } catch (e) { return PR.toast(esc(e.message)); } }
      if (cur !== id) return;
      const d = compare(cache[id], now), n = { "+": 0, "-": 0, "~": 0, "=": 0 }; d.forEach((x) => n[x.k]++);
      box.querySelector(".hs-t").innerHTML = "<b>" + day(v.time) + " " + clock(v.time) + "</b><i class=\"a\">+" + n["+"] + '</i><i class="d">−' + n["-"] + '</i><i class="m">~' + n["~"] + "</i>";
      let h = "", same = [];
      const flush = (end) => { if (!same.length) return; const keep = 1, hide = only && same.length > keep * 2 + 1; if (hide) { const a = h ? same.slice(0, keep) : [], z = end ? [] : same.slice(-keep); h += a.map(one).join("") + '<button type="button" class="hs-gap" data-h="gap">' + t("{n} 段未變更", { n: same.length - a.length - z.length }) + "</button>" + z.map(one).join(""); } else h += same.map(one).join(""); same = []; };
      const one = (x) => '<div class="hs-x k' + ({ "=": "", "-": " del", "+": " ins", "~": " mod" })[x.k] + " t-" + cls(x.b) + '">' + (x.b.type === "page" ? "<h4>" + esc(x.b.text) + "</h4>" : x.k === "~" ? "<p>" + PR.diffWords(PR.plain(x.old.text), PR.plain(x.b.text)) + "</p>" : '<div data-md="' + esc(x.b.md) + '"></div>') + "</div>";
      d.forEach((x) => { if (x.k === "=") same.push(x); else { flush(false); h += one(x); } }); flush(true);
      body.innerHTML = h || '<p class="hint">' + t("與目前內容相同") + "</p>"; body.scrollTop = 0;
      body.querySelectorAll("[data-md]").forEach((el) => PR.blockEditor(el, { value: el.dataset.md, readonly: true }));
      const f = body.querySelector(".del, .ins, .mod"); if (f && f.offsetTop > body.clientHeight - 60) body.scrollTop = f.offsetTop - 80;
    }
    const close = () => { document.removeEventListener("keydown", kd, true); box.classList.remove("open"); setTimeout(() => box.remove(), 260); };
    const kd = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); close(); } else if (/^Arrow(Up|Down)$/.test(e.key) && items.length) { e.preventDefault(); const i = items.findIndex((v) => v.id === cur), j = Math.max(0, Math.min(items.length - 1, i + (e.key === "ArrowDown" ? 1 : -1))); if (j !== i) show(items[j].id); } };
    document.addEventListener("keydown", kd, true);
    box.addEventListener("click", async (e) => {
      if (e.target.closest(".hs-bg")) return close();
      const v = e.target.closest("[data-v]"), b = e.target.closest("[data-h]");
      if (v) return show(v.dataset.v);
      if (!b) return;
      const k = b.dataset.h;
      if (k === "x") return close();
      if (k === "gap" || k === "only") { only = k === "gap" ? false : !only; box.querySelector('[data-h="only"]').classList.toggle("on", only); return cur && show(cur); }
      if (k === "keep") { N.flush(); await new Promise((r) => setTimeout(r, 600)); try { const r = await PR.api(N.url + "/history", { method: "POST", body: {} }); PR.toast(r.kept ? t("已建立版本") : t("內容未變更，未建立新版本"), null, 1600); items = (await PR.api(N.url + "/history")).items || []; paintList(); } catch (err) { PR.toast(esc(err.message)); } return; }
      if (!cur) return;
      if (k === "copy") return navigator.clipboard.writeText(cache[cur]).then(() => PR.toast(t("已複製"), null, 1200));
      if (k === "back") { const old = cache[cur]; try { await PR.api(N.url + "/history", { method: "POST", body: {} }); } catch (err) { /* 留不成也還有「復原」 */ } PR.notePages.load(old); close(); PR.toast(t("已還原"), { label: t("復原"), fn: () => PR.notePages.load(now) }, 9000); }
    });
    paintList(); requestAnimationFrame(() => box.classList.add("open"));
    if (items.length) show(items[0].id); else { box.querySelector('[data-h="back"]').disabled = true; }
  };
})(window.PR);
