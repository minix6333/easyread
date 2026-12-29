/* 看了不忘：憑記憶把一篇論文講一遍，AI 對照五個重點，抓到的亮起來、漏掉的翻過來補上（後端 memo.py）。
   封面就是記憶：越久沒想，顏色越淡、越舊；回想完又鮮豔起來。文獻庫裡回想過的論文都會這樣褪色，「今天」會排出快忘掉的那幾篇。
   PR.memoLeft（多久沒想 → 還記得多少）、PR.memoVivid（還記得多少 → 顏色留幾成）是純函式（tests/test_memo.cjs），和 memo.py 同一條曲線。 */
(function (PR) {
  "use strict";
  PR.memoLeft = (S, last, now) => { const d = Math.max(0, ((now || Date.now()) - new Date(last).getTime()) / 864e5); return S > 0 && Number.isFinite(d) ? 1 / (1 + d / (9 * S)) : 0; };
  PR.memoVivid = (r) => Math.max(0, Math.min(1, (r - 0.66) / 0.3));
  if (!PR.$ || !document.body) return;
  const t = PR.t, esc = PR.esc, still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  let X = null;  // {box, S, ctrl, t0}
  /* 寫到一半去看別的分頁、關掉面板：留著，回來接著寫 */
  const keep = (doc, text) => PR.ls.set("foli-recall", text ? { doc, text } : null), kept = (doc) => { const d = PR.ls.get("foli-recall", null); return d && d.doc === doc ? d.text : ""; };
  PR.memoLeave = () => { if (!X) return; if (X.ctrl) X.ctrl.abort(); const ta = X.box.querySelector(".mc-m textarea"); if (ta && ta.value.trim()) keep(X.S.doc, ta.value); X = null; };
  const cover = (S) => "/p/" + S.doc + "/cover.webp", ring = (r) => '<svg class="mr" viewBox="0 0 64 64"><circle cx="32" cy="32" r="27"/><circle class="v" cx="32" cy="32" r="27" pathLength="100" style="stroke-dasharray:' + Math.round(r * 100) + ' 200"/></svg>';
  PR.memoPane = async function (box, S) {
    X = { box, S, ctrl: null }; if (!S.memo) { try { S.memo = await PR.api("/api/p/" + S.doc + "/memo"); } catch (e) { PR.toast(esc(e.message)); return; } if (!X || X.S !== S) return; }
    const m = S.memo, r = m.last ? PR.memoLeft(m.S, m.last) : 0, v = m.last ? PR.memoVivid(r) : 0;
    box.innerHTML = '<section class="xm2"><div class="mc-l"><div class="mc-c" style="--v:' + v.toFixed(2) + '"><img src="' + cover(S) + '" alt=""><i></i></div>' + (m.last ? '<div class="mc-r">' + ring(r) + "<b>" + Math.round(r * 100) + "<small>%</small></b></div><p>" + t("上次複習：{when}", { when: esc(PR.relTime(m.last)) }) + "</p>" : "<p>" + t("尚未複習") + "</p>") + (m.log && m.log.length > 1 ? '<div class="mc-h" title="' + t("複習紀錄") + '">' + m.log.map((x) => '<i style="--s:' + x.s + '"></i>').join("") + "</div>" : "") + '</div><div class="mc-m"><h2>' + t("寫下記得的重點") + '</h2><textarea spellcheck="false" maxlength="4000" placeholder="' + t("問題、方法、結果、限制") + '"></textarea><footer><span class="grow"></span><button type="button" class="btn accent" data-mm="go">' + PR.icon("l-brain", "sm") + t("比對") + "</button></footer></div></section>";
    const ta = box.querySelector("textarea"); ta.value = kept(S.doc); ta.focus({ preventScroll: true });
  };
  async function go() {
    const { box, S } = X, ta = box.querySelector("textarea"), text = ta.value.trim(), mine = X; if (text.length < 4) return PR.toast(t("請先輸入內容"));
    X.ctrl = new AbortController(); const b = box.querySelector('[data-mm="go"]'); b.disabled = true; b.innerHTML = '<i class="orb busy"></i>' + t("比對中"); ta.readOnly = true;
    try { const d = await PR.aiJob("/api/p/" + S.doc + "/memo", { text }, { signal: X.ctrl.signal, on: (e) => { if (X === mine && e.step === "read") b.lastChild.textContent = t("分析論文中"); } }); if (X !== mine) return; S.memo = d; keep(S.doc, ""); done(d, text); PR.emit && PR.emit("memo", { doc: S.doc, d }); if (PR.lib && PR.lib.loadMemos) PR.lib.loadMemos(); }
    catch (e) { if (X !== mine || e.name === "AbortError") return; b.disabled = false; b.innerHTML = PR.icon("l-brain", "sm") + t("比對"); ta.readOnly = false; PR.toast(esc(e.message)); }
  }
  /* 對完：五塊一塊一塊翻過來，封面的顏色跟著回來 */
  function done(d, text) {
    const { box, S } = X, n = d.now, card = (p, i) => { const k = n.got.includes(i) ? "got" : n.part.includes(i) ? "part" : "miss"; return '<div class="mp ' + k + '" style="--i:' + i + '"><div class="mp-i"><span class="fr">' + PR.icon({ got: "check2", part: "progress", miss: "qmark" }[k]) + '</span><span class="bk"><b>' + PR.icon({ got: "check2", part: "progress", miss: "qmark" }[k], "sm") + esc(p.t) + "</b><em>" + PR.md(p.s) + "</em></span></div></div>"; };
    box.innerHTML = '<section class="xm2 fin"><div class="mc-l"><div class="mc-c" style="--v:0"><img src="' + cover(S) + '" alt=""><i></i></div><div class="mc-r">' + ring(0) + "<b>0<small>%</small></b></div><p>" + t("下次複習：{n} 天後", { n: d.next }) + '</p></div><div class="mc-m"><h2>' + PR.md(n.say) + "</h2>" + (n.fix ? '<p class="xm-warn">' + PR.icon("alertc", "sm") + PR.md(n.fix) + "</p>" : "") + '<div class="mp-g">' + d.pts.map(card).join("") + '</div><details><summary>' + t("填寫內容") + "</summary><p>" + esc(text) + '</p></details><footer><span class="grow"></span><button type="button" class="btn line" data-mm="again">' + PR.icon("redo", "sm") + t("重新填寫") + "</button></footer></div></section>";
    const s = n.s, c = box.querySelector(".mc-c"), v = box.querySelector(".mr .v"), num = box.querySelector(".mc-r b").firstChild;
    requestAnimationFrame(() => { box.querySelectorAll(".mp").forEach((x) => x.classList.add("on")); setTimeout(() => { c.style.setProperty("--v", Math.max(0.25, s)); v.style.strokeDasharray = Math.round(s * 100) + " 200"; const t0 = performance.now(), dur = still() ? 1 : 1100; (function f(now) { const p = Math.min(1, (now - t0) / dur); num.nodeValue = Math.round(s * 100 * (1 - Math.pow(1 - p, 3))); if (p < 1 && num.isConnected) requestAnimationFrame(f); })(t0); if (s >= 0.8 && PR.burst) PR.burst(c.getBoundingClientRect(), { n: 22 }); }, still() ? 0 : 200 + d.pts.length * 170); });
  }
  document.addEventListener("click", (e) => { const b = X && e.target.closest && e.target.closest("[data-mm]"); if (!b || !X.box.contains(b)) return; if (b.dataset.mm === "go") go(); else PR.memoPane(X.box, X.S); });
  document.addEventListener("keydown", (e) => { if (X && (e.metaKey || e.ctrlKey) && e.key === "Enter" && e.target.matches && e.target.matches(".mc-m textarea")) { e.preventDefault(); e.stopImmediatePropagation(); go(); } }, true);
})(window.PR);
