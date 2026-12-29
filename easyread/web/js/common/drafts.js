/* 還沒收好的東西在這台留一份：畫到一半的白板、錄到一半的語音。關了分頁、結束程式、更新重開、當掉，都不會不見。
   放 IndexedDB（圖和聲音 localStorage 放不下），一份筆記／文件（網址）一格；收好了就清掉，沒清掉的，下次打開同一份時照平常的存法收好、放回去。
   正在畫、正在錄的那一格握著一把鎖（分頁沒了鎖就自動放開）：同一份開在兩格時，另一格不會把它當成「上次留下來的」。
   PR.drafts.start(kind) → { keep(v), done(), stop() }、PR.drafts.any()、PR.restoreDrafts(o) */
(function (PR) {
  "use strict";
  const STORE = "drafts", key = (kind) => kind + ":" + location.pathname, lock = (kind) => "foli-draft-" + key(kind);
  const db = () => new Promise((ok, no) => {
    const r = indexedDB.open("foli-drafts", 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  async function now(mode, fn) {
    const d = await db();
    try {
      return await new Promise((ok, no) => {
        const t = d.transaction(STORE, mode), q = fn(t.objectStore(STORE));
        t.oncomplete = () => ok(q.result);
        t.onerror = t.onabort = () => no(t.error);
      });
    } finally { d.close(); }
  }
  let line = Promise.resolve();  // 一件一件來：「留一份」還在寫的時候「清掉」不能插到前面，不然收好的又被當成沒收好
  const run = (mode, fn) => (line = line.catch(() => {}).then(() => now(mode, fn)));
  const open = new Set();

  PR.drafts = {
    any: () => open.size > 0,  // 這一格正在畫、正在錄：外殼先別讓它休息（shell.js 的 sweep）
    start(kind) {
      let free = null, over = false;
      if (navigator.locks) navigator.locks.request(lock(kind), () => (over ? null : new Promise((r) => (free = r)))).catch(() => {});
      open.add(kind);
      const end = () => { over = true; open.delete(kind); if (free) free(); };
      return {
        keep: (v) => run("readwrite", (s) => s.put(Object.assign({ at: Date.now() }, v), key(kind))).catch(() => {}),
        done: () => { end(); return run("readwrite", (s) => s.delete(key(kind))).catch(() => {}); },  // 收好了（或自己說不要存）
        stop: end,  // 沒收成（伺服器連不上）：草稿留著，下次再放回去
      };
    },
    async left(kind) {
      try {
        if (navigator.locks && (await navigator.locks.query()).held.some((l) => l.name === lock(kind))) return null;
        return (await run("readonly", (s) => s.get(key(kind)))) || null;
      } catch (e) { return null; }  // 這個瀏覽器不給用：就當作沒有
    },
  };

  /* 打開一份筆記／文件時叫一次。
     o.upload(file) → src；o.swap(ref, src, bg) → 把原來那張換掉（換不到回 false）；o.add(md) → 放在最後；o.said(kind, src) → 說一聲 */
  PR.restoreDrafts = async function (o) {
    const b = await PR.drafts.left("board");
    if (b && PR.openBoard && (b.els || []).length) {
      const back = (src) => {
        if (!(b.ref && o.swap && o.swap(b.ref, src, !!b.bg))) o.add((b.bg ? "![](" : "![|board](") + src + ")");
        o.said("board", src);
      };
      const box = await PR.openBoard({
        restore: b, quiet: true, bg: b.bg || "", upload: o.upload, onDone: back,
        onSave: b.bg ? async (data, toBlob) => { const src = await o.upload(new File([await toBlob()], "draw.png", { type: "image/png" })); if (src) back(src); } : null,
      });
      if (box) await box._board.close(true);
    }
    const m = await PR.drafts.left("memo");
    if (m && m.blob && m.blob.size > 2000) {
      const d = PR.drafts.start("memo");
      try {
        const src = await o.upload(new File([m.blob], "memo.webm", { type: "audio/webm" }));
        if (!src) return d.stop();
        o.add("![" + (m.cap || "") + "](" + src + ")");
        await d.done();
        o.said("memo", src);
      } catch (e) { d.stop(); }
    }
  };
})(typeof window !== "undefined" && window.PR ? window.PR : globalThis.PR || (globalThis.PR = {}));
