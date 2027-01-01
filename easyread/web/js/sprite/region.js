/* 框選畫面（Windows；Mac 用系統自己的）：把按下那一刻的畫面鋪滿，拖出一塊，交給面板。 */
(function () {
  "use strict";
  const D = window.foliSprite, call = (a, x) => (D ? D.call(a, x) : Promise.resolve(null)), el = document.querySelector("#rg"), bx = el.querySelector(".bx"), tag = bx.querySelector("b"); let p = null, done = false;
  const draw = (x, y, w, h) => { bx.style.cssText = "left:" + x + "px;top:" + y + "px;width:" + w + "px;height:" + h + "px"; tag.textContent = Math.round(w * devicePixelRatio) + " × " + Math.round(h * devicePixelRatio); tag.classList.toggle("up", y + h > innerHeight - 40); }, rect = (e) => { const x = Math.max(0, Math.min(p.x, e.clientX)), y = Math.max(0, Math.min(p.y, e.clientY)); return [x, y, Math.min(innerWidth, Math.max(p.x, e.clientX)) - x, Math.min(innerHeight, Math.max(p.y, e.clientY)) - y]; }, end = (r) => { if (done) return; done = true; call("region", r); };
  addEventListener("pointerdown", (e) => { if (e.button) return end(null); p = { x: e.clientX, y: e.clientY }; el.classList.add("on"); el.setPointerCapture(e.pointerId); draw(p.x, p.y, 0, 0); });
  addEventListener("pointermove", (e) => { if (p) draw(...rect(e)); }); addEventListener("pointerup", (e) => { if (!p) return; const [x, y, w, h] = rect(e); p = null; if (w < 7 || h < 7) { el.classList.remove("on"); return; } end({ x, y, w, h }); });
  addEventListener("keydown", (e) => { if (e.key === "Escape") end(null); }); addEventListener("contextmenu", (e) => { e.preventDefault(); end(null); });
  call("screen-image").then(async (src) => { const im = new Image(); im.src = src; try { await im.decode(); } catch (_) { return end(null); } el.style.backgroundImage = "url(" + src + ")"; requestAnimationFrame(() => requestAnimationFrame(() => call("screen-show"))); });
})();
