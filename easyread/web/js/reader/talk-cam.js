/* 帶著看圖（講稿頁和計時練習用）：講到哪一句，圖就移到現在講的那一塊，其他地方暗下來；沒有指定位置的那幾句看整張。
   html(f) 畫一張，aim(框, 句子的 fig) 移過去。位置是產生講稿時模型看著圖標的（talk.py 的 where），存成頁面座標。 */
(function (PR) {
  "use strict";
  const size = (n) => (((PR.state.paper || {}).meta || {}).pages || [])[n - 1] || { w: 612, h: 792 }, pc = (v) => (v * 100).toFixed(2) + "%";
  const cam = PR.talkCam = {
    key: (f) => f.p + ":" + f.r.join(),
    ratio(f) { const m = size(f.p), [a, b, c, d] = f.r; return ((c - a) * m.w) / ((d - b) * m.h); },
    html(f) {
      const [a, b, c, d] = f.r;
      return '<div class="tlk-cam" data-k="' + cam.key(f) + '" style="--ar:' + cam.ratio(f).toFixed(4) + '"><div class="tlk-mv"><img alt="" decoding="async" loading="lazy" draggable="false" src="' + PR.esc(PR.pageImg(f.p, 1600)) + '" style="object-view-box:inset(' + [b, 1 - c, 1 - d, a].map(pc).join(" ") + ')"><i class="tlk-spot"></i></div></div>';
    },
    /* 那一塊最多放大到框的八成多；已經很大的就不動鏡頭，只讓旁邊暗下來 */
    frame(f, most) {
      if (!f || !f.b) return null;
      const [a, b, c, d] = f.r, w = c - a, h = d - b, x = (f.b[0] - a) / w, y = (f.b[1] - b) / h, bw = (f.b[2] - f.b[0]) / w, bh = (f.b[3] - f.b[1]) / h;
      const z = Math.max(1, Math.min(most || 2.6, 0.84 / bw, 0.84 / bh)), at = (v) => Math.max(1 - z, Math.min(0, 0.5 - z * v));
      return { x, y, w: bw, h: bh, z, tx: at(x + bw / 2), ty: at(y + bh / 2) };
    },
    aim(el, f, most) {
      if (!el) return;
      const s = cam.frame(f, most), k = s ? [s.x, s.y, s.w, s.h].join() : ""; if (el.dataset.at === k) return;
      const was = el.dataset.at, mv = el.firstElementChild, sp = mv.querySelector(".tlk-spot"); el.dataset.at = k;
      el.classList.toggle("on", !!s);
      mv.style.transform = s ? "translate(" + pc(s.tx) + "," + pc(s.ty) + ") scale(" + s.z.toFixed(3) + ")" : "";
      if (!s) return;
      if (!was) sp.style.transition = "opacity .3s";  // 從整張圖進來：框直接出現在那一塊，不要從上一個位置飛過來
      sp.style.cssText += ";left:" + pc(s.x) + ";top:" + pc(s.y) + ";width:" + pc(s.w) + ";height:" + pc(s.h) + ";--z:" + s.z.toFixed(3);
      if (!was) { sp.offsetWidth; sp.style.transition = ""; }
      if (s.z > 1.25) cam.sharp(mv.querySelector("img"), f.p, el.clientWidth * s.z);
    },
    /* 放大之後換一張清楚的（先解好碼再換，不會閃） */
    sharp(img, n, w) {
      const m = size(n), want = w * (window.devicePixelRatio || 1) > 1300 ? 2400 : 0; if (!want || img.dataset.big || !m) return;
      img.dataset.big = "1"; const src = PR.pageImg(n, want), b = new Image(); b.src = src; b.decode().then(() => { if (img.isConnected) img.src = src; }).catch(() => { delete img.dataset.big; });
    },
  };
})(window.PR);
