/* 產生簡報（後端 slides.py）：AI 一張一張寫，寫好的就發一張出來，疊成一疊；全部好了存成筆記，直接打開，按一下就能放映。 */
(function (PR) {
  "use strict";
  if (!PR.$) return;
  const t = PR.t, esc = PR.esc, still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  let box = null, stop = null, n = 0;
  const STEP = { read: t("讀取內容"), write: t("產生大綱"), figs: t("擷取圖表") };
  PR.deckOn = () => !!box;
  PR.makeDeck = async function (o) {
    if (box) return; const doc = (o && o.doc) || PR.pid; n = 0;
    box = PR.el("div", { id: "deck", role: "status" }, '<div class="dck-f"></div><footer><i class="orb busy"></i><span>' + STEP.read + '</span><em></em><button type="button" title="' + t("取消") + '">' + PR.icon("x", "sm") + "</button></footer>");
    document.body.append(box); requestAnimationFrame(() => box && box.classList.add("open")); PR.emit && PR.emit("tools");
    stop = new AbortController(); box.querySelector("button").onclick = () => { stop.abort(); shut(); };
    try {
      const d = await PR.aiJob("/api/p/" + doc + "/slides", Object.assign({ n: 12 }, (o && o.body) || {}), { signal: stop.signal, on: (e) => { if (!box) return; if (e.step) box.querySelector("span").textContent = STEP[e.step] || STEP.write; if (e.slide) deal(e.slide); } });
      if (!box) return; const at = box; box.classList.add("done"); await new Promise((f) => setTimeout(f, still() ? 0 : 520)); if (box === at) shut();
      const url = "/note/" + d.note; if (PR.navigate) PR.navigate(url); else location.href = url; PR.notesChanged && PR.notesChanged();
    } catch (e) { shut(); if (e.name !== "AbortError") PR.toast(t("無法產生簡報：{msg}", { msg: esc(e.message) })); }
  };
  /* 發一張：從右下飛進來，扇形排開，最多看得到八張 */
  function deal(s) {
    const f = box.querySelector(".dck-f"), c = PR.el("div", { class: "dck-c" }, "<b>" + esc(s.t) + "</b><i></i><i></i>" + (s.fig ? "<u></u>" : "")); f.append(c); n++; box.querySelector("em").textContent = n;
    const cs = Array.from(f.children); while (cs.length > 7) cs.shift().remove(); cs.forEach((x, i) => { const k = i - (cs.length - 1) / 2; x.style.setProperty("--k", k.toFixed(2)); x.style.zIndex = i; });
    if (!still()) c.animate([{ opacity: 0, transform: "translate(120px,60px) rotate(24deg) scale(.8)" }, { opacity: 1, transform: "none" }], { duration: 620, easing: "cubic-bezier(.2,1.3,.36,1)", composite: "accumulate" });
  }
  function shut() { const b = box; box = null; if (!b) return; b.classList.remove("open"); setTimeout(() => b.remove(), 320); PR.emit && PR.emit("tools"); }
})(window.PR);
