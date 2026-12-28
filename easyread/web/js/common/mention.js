/* 「@」提到：筆記裡打 @（或 ＠）連到文獻庫的一篇文件、另一份筆記；在閱讀頁打 @12 是「這一篇的第 12 頁」。
   區塊編輯器（blocks.js）打 @ 時來這裡找：PR.mentions.find(找的字) → [{ icon, label, sub, text, url }]
   連結的字：文件用「第一作者 年」（像 Karan 2026；沒有作者就用原文標題）、這一篇的某一頁用「p.12」、筆記用它的標題。
   清單一分鐘內重複用（打字一個字一個字找，不用每次都問伺服器）。 */
(function (PR) {
  "use strict";
  let data = null, at = 0, loading = null;
  function load() {
    if (data && Date.now() - at < 60000) return Promise.resolve(data);
    if (!loading) {
      loading = Promise.all([PR.api("/api/library").catch(() => ({ items: [] })), PR.api("/api/notes").catch(() => ({ items: [] }))]).then(([lib, notes]) => {
        data = { papers: (lib.items || []).filter((x) => x && x.id), notes: (notes.items || []).filter((x) => x && x.id) };
        at = Date.now(); loading = null;
        return data;
      });
    }
    return loading;
  }
  const norm = (s) => String(s || "").toLowerCase();
  const clean = (s) => String(s || "").replace(/^\s*Microsoft (?:PowerPoint|Word)\s*-\s*/i, "").replace(/\s*-\s*(?:Copy|複製|副本)\s*$/i, "").replace(/\.(pdf|pptx?|docx?)$/i, "").trim();
  const title = (p) => clean(p.title_en || p.title_zh || p.short_zh) || p.id;  // 原文的標題（和文獻庫的卡片一樣）
  function surname(authors) {
    const first = String(authors || "").split(/[,;，、]|\band\b/)[0].trim();
    const w = first.split(/\s+/);
    return /^[A-Za-z]/.test(first) && w.length > 1 ? w[w.length - 1] : first;
  }
  const cite = (p) => { const a = surname(p.authors), y = String(p.year || "").match(/\d{4}/); return a && y ? a + " " + y[0] : a || title(p); };
  /* 日期：今天、明天、後天、週五（下一個週五）、下週三、12/31、2027-01-05、3天後 → [{ icon, label, sub, put: "@2026-12-31" }]。純函式的部分是 PR.parseDay（tests/test_mention_day.cjs） */
  const iso = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const WD = "日一二三四五六";  // i18n-ok 星期的字
  PR.parseDay = function (q, now) {
    const t0 = new Date(now || Date.now()), base = new Date(t0.getFullYear(), t0.getMonth(), t0.getDate()), add = (n) => iso(new Date(base.getFullYear(), base.getMonth(), base.getDate() + n));
    q = String(q || "").trim().toLowerCase();
    if (/^(今天|今日|today)$/.test(q)) return add(0); if (/^(明天|明日|tomorrow)$/.test(q)) return add(1); if (/^(後天|后天)$/.test(q)) return add(2); if (/^(昨天|yesterday)$/.test(q)) return add(-1);  // i18n-ok 打中文也認得
    let m = /^(\d{1,3})\s*(天|週|周|days?|weeks?|d|w)(後|后|later)?$/.exec(q); if (m) return add(+m[1] * (/^(週|周|w)/.test(m[2]) ? 7 : 1));  // i18n-ok
    m = /^(下)?(?:週|周|星期|禮拜)([日天一二三四五六])$/.exec(q); if (m) { const w = m[2] === "天" ? 0 : WD.indexOf(m[2]); let k = (w - base.getDay() + 7) % 7; if (m[1]) { k = (8 - (base.getDay() || 7)) + ((w || 7) - 1); } else if (k === 0) k = 7; return add(k); }  // i18n-ok
    m = /^(?:(\d{4})[-/.年])?(\d{1,2})[-/.月](\d{1,2})日?$/.exec(q);  // i18n-ok
    if (m && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31) { const d = new Date(m[1] ? +m[1] : base.getFullYear(), +m[2] - 1, +m[3]); if (!m[1] && base - d > 864e5 * 60) d.setFullYear(d.getFullYear() + 1); return iso(d); }  // 沒寫年份、又過很久了：明年的
    return "";
  };
  const dayItem = (label, d) => { const w = new Date(d + "T00:00"); return { icon: "calendar", label, sub: (w.getMonth() + 1) + "/" + w.getDate() + "（" + WD[w.getDay()] + "）", put: "@" + d }; };  // i18n-ok 日期的括號
  PR.mentions = {
    dates(q) {
      if (!q) return [["今天", PR.t("今天")], ["明天", PR.t("明天")]].map(([k, l]) => dayItem(l, PR.parseDay(k)));  // i18n-ok
      const d = PR.parseDay(q), out = d ? [dayItem(q, d)] : [];
      if (!d) for (const [k, l] of [["今天", PR.t("今天")], ["明天", PR.t("明天")], ["後天", PR.t("後天")], ["下週一", PR.t("下週一")]]) if (l.startsWith(q) || k.startsWith(q)) out.push(dayItem(l, PR.parseDay(k)));  // i18n-ok
      return out;
    },
    async find(q) {
      const d = await load();
      q = String(q || "").trim();
      const words = norm(q).split(/\s+/).filter(Boolean), hit = (s) => words.every((w) => s.includes(w));
      const here = PR.pid && PR.state && PR.state.paper ? PR.pid : "";
      const self = PR.note && PR.note.id;
      const out = [];
      const pm = /^(?:p\.?|第)?\s*(\d{1,4})\s*頁?$/i.exec(q);
      if (here && pm) {
        const n = +pm[1], max = ((PR.state.paper.meta || {}).pages || []).length || 9999;
        if (n >= 1 && n <= max) out.push({ icon: "page", label: PR.t("這一篇的第 {n} 頁", { n }), sub: "p." + n, text: "p." + n, url: "/read/" + here + "#page=" + n });
      }
      const linked = new Set((PR.note && PR.note.st && PR.note.st.note && PR.note.st.note.papers) || []);  // 筆記頁：這份筆記連著的那幾篇排前面
      const papers = d.papers.filter((p) => !words.length || hit(norm([p.title_en, p.title_zh, p.short_zh, p.authors, p.year].join(" "))));
      const rank = (p) => (p.id === here ? 2 : linked.has(p.id) ? 1 : 0);
      papers.sort((a, b) => rank(b) - rank(a));
      for (const p of papers.slice(0, 6)) { const t = title(p), c = cite(p); out.push({ icon: "doc", label: t, sub: c !== t ? c : "", text: c, url: "/read/" + p.id }); }
      const notes = d.notes.filter((n) => n.id !== self && (!words.length || hit(norm((n.title || "") + " " + (n.folder || "")))));
      for (const n of notes.slice(0, words.length ? 5 : 3)) {
        const name = (n.title || "").trim() || PR.t("未命名筆記");
        out.push({ icon: "notes", label: name, sub: n.folder || "", text: name, url: "/note/" + n.id });
      }
      return out;
    },
  };
})(window.PR);
