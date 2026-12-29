/* 快速記事（外殼這邊）：最上面一層透明的 iframe（/sheets），打開時整個 App 淡出去，只剩底下那片流體，紙散在上面。
   - ⌘J 開關（在任何分頁都行）；分頁列右邊有一顆紙的按鈕；主頁那一疊（library/stack.js）點了就從那一疊飛出來。
   - 那一格平常藏著、先載好（開 App 之後閒下來才載），打開的時候馬上就有。
   - 桌面版：浮在最上面的一張（float）、全系統的快捷鍵（設定裡可以改、可以關）由主程式開視窗，見 electron/sheet-float.cjs。
   PR.sheets1：open(o)、close()、toggle()、isOpen()、float(rect)。 */
(function (PR) {
  "use strict";
  let fr = null, on = false, ready = null;
  const desk = () => { try { return fr && fr.contentWindow && fr.contentWindow.PR && fr.contentWindow.PR.desk; } catch (e) { return null; } };
  function load() {
    if (ready) return ready;
    fr = PR.el("iframe", { id: "sheets1", title: PR.t("快速記事"), src: "/sheets", "aria-hidden": "true", tabindex: "-1" });
    document.body.append(fr);
    ready = new Promise((ok) => { const t0 = Date.now(), w = setInterval(() => { if (desk() || Date.now() - t0 > 12000) { clearInterval(w); ok(desk()); } }, 25); });
    return ready;
  }
  /* 主頁那一疊現在在畫面上嗎？每一張在哪裡（換成外殼的座標） */
  function home() {
    if (!PR.shell || !PR.shell.homeRects) return null;
    return PR.shell.homeRects();
  }
  async function open(o) {
    o = o || {};
    if (on) { const d = desk(); if (d) d.open(o); return; }
    on = true;
    if (PR.closeMenu) PR.closeMenu();
    const d = await load();
    if (!d) { on = false; return PR.toast && PR.toast(PR.t("無法開啟，請稍後再試")); }
    let from = o.from || home();
    if (!from) { const b = PR.$('#tabs [data-act="sheets"]'), r = b && b.getBoundingClientRect(); if (r) from = [{ x: r.left + r.width / 2, y: r.top + r.height / 2, s: 0.05, r: 0 }]; }
    document.body.classList.add("sheets-on"); fr.classList.add("on"); fr.removeAttribute("aria-hidden");
    if (PR.flux) PR.flux.kick(1);
    tellHome("out");
    fr.focus();  // 要在打開之前：之後再叫一次會把裡面已經放好的游標搶走
    await d.open(Object.assign({}, o, { from }));
  }
  function close() {
    const d = desk(); if (!on || !d) return;
    d.close(home());
    document.body.classList.remove("sheets-on");
    if (PR.flux) PR.flux.kick(0.7);
  }
  function tellHome(state) { const w = PR.shell && PR.shell.lib && PR.shell.lib(); try { if (w && w.PR && w.PR.stack) w.PR.stack.state(state); } catch (e) { /* 文獻庫還沒載好 */ } }
  const toggle = (o) => (on ? close() : open(o));
  window.addEventListener("message", (e) => {
    const m = e.data;
    if (e.origin !== location.origin || !m || !m.easyread) return;
    if (m.type === "sheets-closed") { on = false; if (fr) { fr.classList.remove("on"); fr.setAttribute("aria-hidden", "true"); } document.body.classList.remove("sheets-on"); tellHome("in"); if (PR.shell && PR.shell.refocus) PR.shell.refocus(); }
    else if (m.type === "sheets-closing") document.body.classList.remove("sheets-on");
    else if (m.type === "sheets-changed") tellHome("changed");
    else if (m.type === "sheets-open") open(m.o);
  });
  PR.sheets1 = { open, close, toggle, isOpen: () => on, warm: () => load().then((d) => { if (d && !on) d.prime(); return d; }),
    button: () => '<button class="btn icon" data-act="sheets" title="' + (PR.kbd ? PR.kbd(PR.t("快速記事（⌘J）")) : PR.t("快速記事（⌘J）")) + '">' + PR.icon("sheets", "sm") + "</button>",
    float(r) { const d = window.easyreadDesktop; if (d && d.sheetFloat) d.sheetFloat(Object.assign({}, r, { x: Math.round(window.screenX + r.x), y: Math.round(window.screenY + (window.outerHeight - window.innerHeight) + r.y) })); else window.open("/sheets?float=" + r.id, "foli-sheet-" + r.id, "popup,width=" + r.w + ",height=" + r.h); },
  };
  /* 全系統的快捷鍵：在別的程式裡按也會浮出一張（桌面版）。記在這台；沒設過用預設的，"" 是關掉 */
  PR.sheets1.key = async (k) => {
    const d = window.easyreadDesktop; if (!d || !d.sheetKey) return null;
    if (k !== undefined) PR.ls.set("foli-sheet-key", k);
    const v = PR.ls.get("foli-sheet-key", null);
    return d.sheetKey(v).catch(() => ({ ok: false, key: "" }));
  };
  PR.sheets1.key();
  setTimeout(() => (window.requestIdleCallback || ((f) => f()))(() => load(), { timeout: 4000 }), 5200);  // 主頁那一疊滑過去時會提早叫它載（warm）
})(window.PR);
