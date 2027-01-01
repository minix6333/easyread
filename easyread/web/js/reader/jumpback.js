/* 跳转后能回去：点引用 [n]、“公式 (4)”、目录、笔记卡片这类跳到远处时，记下原来的位置，
   左下角出现“返回刚才读的地方”；浏览器的后退（Alt+←、鼠标侧键、手机返回手势）也能回去。跳了几次就能回几次。 */
(function (PR) {
  "use strict";
  const stack = [], ahead = [];  // ahead：退回來之後，還可以再往前的
  let btn = null;
  /* 程式裡（分頁的外殼）上一頁由外殼管，不往瀏覽器的歷史裡放東西：每一格的歷史是連在一起的，退的時候會退到別份文件 */
  const inShell = (() => { try { return !!(PR.framed && window.parent.PR.shell.travel); } catch (e) { return false; } })();
  const note = () => { if (inShell) return; try { history.pushState({ easyreadBack: stack.length }, "", location.href); } catch (e) { /* file:// 下可能不让改历史 */ } };
  let hit = null;  // 刚才点的是哪一段（点了这段里的 [n]、“公式 (4)”），回来时高亮的就是它
  document.addEventListener("pointerdown", (e) => {
    const b = e.target.closest && e.target.closest('#paper [id^="b-"]');
    hit = b ? { el: b, t: Date.now() } : null;
  }, true);

  /* 在跳转前调用：目标就在眼前（一屏以内）就不记 */
  PR.rememberSpot = function (target) {
    const r = target.getBoundingClientRect();
    if (r.top > -innerHeight * 0.5 && r.bottom < innerHeight * 1.5) return;
    const from = hit && Date.now() - hit.t < 3000 && hit.el.isConnected ? hit.el : null;  // 从目录、笔记卡片跳的就没有
    hit = null;
    const id = from ? from.id.slice(2) : PR.readingBlock();
    const el = document.getElementById("b-" + id) || document.getElementById("b-head");
    stack.push({ id, off: el ? el.getBoundingClientRect().top : 0, y: scrollY, exact: !!from }); ahead.length = 0;
    if (stack.length > 30) stack.shift();
    note(); show();
  };

  /* PDF 上跳（預覽卡的「跳過去」）：記下 PDF 讀到哪（第幾頁、頁內多高）；按鈕、瀏覽器後退一樣回得去 */
  PR.rememberPdfSpot = function () {
    const spot = PR.pdfSpotNow && PR.pdfSpotNow();
    if (!spot) return;
    stack.push({ pdf: spot }); ahead.length = 0;
    if (stack.length > 30) stack.shift();
    note(); show();
  };

  function label() {
    const s = stack[stack.length - 1];
    if (s && s.pdf) return PR.t("回到第 {page} 頁", { page: s.pdf.i + 1 });
    const sec = s && PR.blockById[s.id] && PR.sectionOf ? PR.sectionOf(s.id) : "";
    return sec ? PR.t("返回先前位置：{sec}", { sec }) : PR.t("返回先前位置");
  }
  function show() {
    if (!btn) {
      btn = PR.el("button", { class: "jump-back", type: "button", title: PR.t("返回先前位置") });
      btn.onclick = () => (history.state && history.state.easyreadBack ? history.back() : goBack());
      document.body.appendChild(btn);
    }
    btn.innerHTML = PR.icon("back", "sm") + "<span>" + PR.esc(label()) + "</span>" + (stack.length > 1 ? "<em>" + stack.length + "</em>" : "");
    btn.hidden = false;
  }
  const spotNow = () => { const pdf = PR.pdfMain && PR.pdfMain() && PR.pdfSpotNow && PR.pdfSpotNow(); if (pdf) return { pdf }; const id = PR.readingBlock && PR.readingBlock(), el = document.getElementById("b-" + id); return { id, off: el ? el.getBoundingClientRect().top : 0, y: scrollY }; };
  function goBack() {
    const s = stack.pop();
    if (!s) return;
    ahead.push(spotNow());
    if (s.pdf) {
      const now = PR.pdfSpotNow && PR.pdfSpotNow(); if (PR.pdfRestoreSpot) PR.pdfRestoreSpot(s.pdf, !!now && Math.abs(now.i - s.pdf.i) < 2);  // 隔很多頁就直接到位，不要一路捲過去
      if (stack.length) show(); else btn.hidden = true;
      return;
    }
    const el = document.getElementById("b-" + s.id);
    if (el && s.exact) {  // 知道是从哪段跳走的：把那段放回屏幕中间并高亮
      PR.centerOn(el);
      el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash");
    } else if (el) window.scrollTo({ top: scrollY + el.getBoundingClientRect().top - s.off, behavior: "smooth" });  // 不知道：回到原来的位置，不乱高亮
    else window.scrollTo({ top: s.y, behavior: "smooth" });
    if (stack.length) show(); else btn.hidden = true;
  }
  window.addEventListener("popstate", () => { if (stack.length) goBack(); });
  /* 上一頁、下一頁（滑鼠側鍵，由外殼來問）：這一格有地方可以退就退，回 true；沒有就交給外殼回前一個分頁 */
  PR.stepBack = () => { if (!stack.length) return false; goBack(); return true; };
  PR.stepForth = () => { const s = ahead.pop(); if (!s) return false; const keep = ahead.slice(); stack.push(spotNow()); stack.push(s); goBack(); ahead.length = 0; ahead.push(...keep); return true; };

  /* 自己滚回原处了，按钮就收起来 */
  const sc = PR.$(".pv-scroll");
  if (sc) sc.addEventListener("scroll", PR.debounce(() => {  // PDF：捲回記下的那一頁附近
    const s = stack[stack.length - 1], now = s && s.pdf && PR.pdfSpotNow && PR.pdfSpotNow();
    if (!now || !btn || btn.hidden) return;
    const node = (PR.pageNodes()[s.pdf.i] || {}).node, h = node ? node.offsetHeight : 0;
    if (h && now.i === s.pdf.i && Math.abs(now.frac - s.pdf.frac) * h < sc.clientHeight * 0.4) { stack.pop(); if (stack.length) show(); else btn.hidden = true; }
  }, 300), { passive: true });
  window.addEventListener("scroll", PR.debounce(() => {
    const s = stack[stack.length - 1];
    if (!s || s.pdf || !btn || btn.hidden) return;
    const el = document.getElementById("b-" + s.id);
    if (el && Math.abs(el.getBoundingClientRect().top - s.off) < innerHeight * 0.4) { stack.pop(); if (stack.length) show(); else btn.hidden = true; }
  }, 300), { passive: true });
})(window.PR);
