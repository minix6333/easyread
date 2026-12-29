/* 阅读页的数据与保存。
   - paper / discussion / layout / job 来自翻译方，只读；
   - reader（我的修改、笔记、论文笔记、进度）只通过“操作”改：先进浏览器里的待存队列，再发给本地服务，
     服务确认写进 reader.json 后才从队列删。断网、服务没开、页面崩了，队列都还在，下次自动补发。
   - 离线版（导出的单文件）没有服务，队列本身就是存储，可导出后并回。 */
(function (PR) {
  "use strict";
  const S = (PR.state = { paper: null, discussion: { entries: [] }, reader: {}, layout: {}, item: {}, job: {}, images: {}, versions: {}, engine: "none" });
  let mode = "server";
  let serverReader = null;
  let outbox = [];
  let outboxKey = "";
  let flushing = false, retryMs = 1500, retryT = null, flushT = null;
  const client = PR.uid("c");
  PR.pid = decodeURIComponent((location.pathname.match(/\/read\/([^/]+)/) || [])[1] || "");
  const base = () => "/api/p/" + PR.pid;

  PR.store = { get mode() { return mode; }, get pending() { return outbox.length; } };

  /* ---------- 和 Python store.apply_ops 同一套规则 ---------- */
  function applyOps(reader, ops) {
    reader.edits = reader.edits || {};
    reader.notes = reader.notes || {};
    reader.progress = reader.progress || {};
    for (const op of ops) {
      const at = op.at || PR.nowIso();
      if (op.op === "edit") {
        const cur = reader.edits[op.block];
        if (cur && (cur.at || "") > at) continue;
        if (op.zh == null) { if (cur) reader.edits[op.block] = { reverted: true, prev: cur.zh, at }; }
        else {
          const e = { zh: op.zh, base: op.base || "", at };
          if (cur && cur.zh && cur.zh !== op.zh) e.prev = cur.zh;
          reader.edits[op.block] = e;
        }
      } else if (op.op === "note") {
        const cur = reader.notes[op.note.id];
        if (cur && (cur.updated || "") > (op.note.updated || "")) continue;
        reader.notes[op.note.id] = JSON.parse(JSON.stringify(op.note));
      } else if (op.op === "note_del") {
        const cur = reader.notes[op.id];
        if (!cur || at >= (cur.updated || "")) reader.notes[op.id] = { ...(cur || { id: op.id }), deleted: true, updated: at };
      } else if (op.op === "paper_note") {
        const cur = reader.paper_note || {};
        if (at >= (cur.at || "")) reader.paper_note = { body: op.body || "", at };
      } else if (op.op === "page_note") {  // 每一頁自己的筆記，鍵是頁碼
        reader.page_notes = reader.page_notes || {};
        const page = String(op.page || ""), cur = reader.page_notes[page] || {};
        if (/^\d+$/.test(page) && at >= (cur.at || "")) reader.page_notes[page] = Object.assign({ body: op.body || "", at }, op.star ? { star: true } : {});
      } else if (op.op === "progress") {
        if (at >= (reader.progress.at || "")) Object.assign(reader.progress, { block: op.block, at }, op.ratio != null ? { ratio: op.ratio } : {}, op.page != null ? { page: op.page } : {});
      }
    }
    return reader;
  }

  function rebuildReader() { S.reader = applyOps(JSON.parse(JSON.stringify(serverReader || {})), outbox); }
  function saveOutbox() { if (!PR.ls.set(outboxKey, outbox)) setStatus("error", PR.t("浏览器存储已满，修改只在内存里，请尽快导出")); }
  function setStatus(s, text) { PR.store.status = s; PR.emit("status", { s, text, pending: outbox.length }); }
  function statusIdle() {
    if (mode === "static") setStatus("local", outbox.length ? PR.t("存在本浏览器") : PR.t("离线版"));
    else setStatus("saved", PR.t("已保存"));
  }

  /* 页面调用这个提交修改 */
  let ready = false;  // 文件載進來了沒（PR.load 成功才是）
  PR.commit = function (op) {
    if (!ready) return;  // 文件沒載成（已經刪掉的那種）：沒有東西可以存。以前關掉這種分頁時還是會送一筆「閱讀進度」，沒有權杖、被伺服器擋掉，還一直重試
    if ((PR.chatOnly || PR.notesOnly) && op.op === "progress") return;  // 問 AI 的獨立視窗沒有在讀：不能把主視窗記的閱讀位置蓋掉
    op.at = op.at || PR.nowIso();
    // 同一目标还没发出去的旧操作合并掉，避免队列无限长
    if (op.op === "note") outbox = outbox.filter((o) => !(o.op === "note" && o.note.id === op.note.id));
    if (op.op === "edit") outbox = outbox.filter((o) => !(o.op === "edit" && o.block === op.block));
    if (op.op === "progress" || op.op === "paper_note") outbox = outbox.filter((o) => o.op !== op.op);
    if (op.op === "page_note") outbox = outbox.filter((o) => !(o.op === "page_note" && String(o.page) === String(op.page)));
    outbox.push(op);
    saveOutbox();
    rebuildReader();
    PR.emit("reader", op);
    if (mode === "server") { if (op.op !== "progress") setStatus("saving", PR.t("保存中")); scheduleFlush(op.op === "progress" ? 3000 : 250); }
    else statusIdle();
  };

  function scheduleFlush(ms) { clearTimeout(flushT); flushT = setTimeout(flush, ms); }

  async function flush(leaving) {
    if (!ready || mode !== "server" || flushing || !outbox.length) return;
    flushing = true;
    const batch = outbox.slice();
    try {
      const r = await fetch(base() + "/ops", {
        method: "POST", headers: { "Content-Type": "application/json", "X-Token": PR.token || "" },
        body: JSON.stringify({ ops: batch, client }), ...(leaving ? { keepalive: true } : {}),  // 關頁面時也要送到
      });
      if (r.status === 403) { await reloadToken(); throw new Error("token"); }
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.status);
      const res = await r.json();
      outbox = outbox.filter((o) => !batch.includes(o));   // 已落盘的删掉，期间新加的保留
      saveOutbox();
      serverReader = applyOps(JSON.parse(JSON.stringify(serverReader || {})), batch);
      serverReader.rev = res.rev;
      // 只认 reader 的新版本：paper / layout 等要由轮询去取内容，这里提前记上版本号，轮询就以为没变、不再重画
      // reader 也一樣：寫之前的版本要就是我們看過的那一版，才算「這裡已經是最新的」。中間別人也寫過（問 AI 的小視窗、電腦上的 AI、
      // 瀏覽器擴充功能、另一台）就不記，讓輪詢把它拿回來——以前一律記上，剛好在捲動（送進度）時，那則筆記就一直不出現
      if (res.versions && res.versions.reader && (res.before === undefined || res.before === S.versions.reader)) S.versions.reader = res.after || res.versions.reader;
      rebuildReader();
      retryMs = 1500;
      if (outbox.length) scheduleFlush(50); else statusIdle();
    } catch (e) {
      setStatus("offline", PR.t("未连上本地服务，{n} 条修改暂存在浏览器", { n: outbox.length }));
      clearTimeout(retryT);
      retryT = setTimeout(flush, retryMs);
      retryMs = Math.min(retryMs * 2, 15000);
    } finally {
      flushing = false;
    }
  }
  PR.flush = flush;

  async function reloadToken() {
    try { PR.token = (await (await fetch(base() + "/state", { cache: "no-store" })).json()).token; } catch (e) { /* 下次重试 */ }
  }

  /* ---------- 载入 ---------- */
  PR.load = async function () {
    const embedded = document.getElementById("pr-data");
    if (embedded) {
      const d = JSON.parse(embedded.textContent);
      mode = "static";
      Object.assign(S, { paper: d.paper, discussion: d.discussion || { entries: [] }, layout: d.layout || {}, images: d.images || {}, item: d.item || {}, chat: d.chat || null, demo: d.demo || null });
      serverReader = d.reader || {};
      PR.pid = PR.pid || (S.paper.meta.source_sha256 || "paper").slice(0, 12);
    } else {
      if (!PR.pid) throw new Error(PR.t("地址里没有论文 id"));
      const r = await fetch(base() + "/state", { cache: "no-store" });
      if (!r.ok) { const err = new Error(r.status === 404 ? PR.t("文献库里没有这篇论文") : PR.t("读取数据失败：{status}", { status: r.status })); err.status = r.status; throw err; }
      const d = await r.json();
      PR.token = d.token;
      if (PR.xt && d.id && d.id !== PR.pid) { PR.pid = d.id; history.replaceState(null, "", "/read/" + d.id + location.search + location.hash); }  // 瀏覽器裡：先用網址的代號開，抓完才知道是哪一份
      if (PR.xt) PR.xt.where = d.where || "";
      Object.assign(S, { paper: d.paper, discussion: d.discussion, layout: d.layout || {}, item: d.item || {}, job: d.job || {}, versions: d.versions, engine: d.engine });
      serverReader = d.reader || {};
    }
    const ov = (S.item || {}).meta_override || {};
    for (const [k, v] of Object.entries(ov)) if (v) S.paper.meta[k] = v;
    outboxKey = "pr-outbox-" + PR.pid + (mode === "static" ? "-static" : "");
    ready = true;
    PR.paperKey = PR.pid;
    outbox = PR.ls.get(outboxKey, []);
    rebuildReader();
    if (mode === "server" && outbox.length) { setStatus("saving", PR.t("补存上次未保存的 {n} 条修改", { n: outbox.length })); scheduleFlush(300); }
    else statusIdle();
  };

  PR.imageUrl = (rel) => (mode === "static" ? S.images[rel] || "" : "/p/" + PR.pid + "/" + rel);
  PR.pdfUrl = (page) => (mode === "static" ? "" : "/p/" + PR.pid + "/source.pdf#page=" + page);
  PR.canAsk = () => mode === "server" && S.engine && S.engine !== "none";

  /* ---------- 轮询：翻译方追加讨论/译文、后台翻译进度、另一个标签页改了笔记 ---------- */
  let missing = 0;
  /* 外殼裡沒在看的分頁（iframe 是 visibility:hidden，document.hidden 還是 false）：不用每 2.5 秒問一次；切回來時 focus 會馬上問 */
  const tabHidden = () => { try { const f = window.frameElement; return !!(f && f.classList.contains("hidden")); } catch (e) { return false; } };
  async function poll() {
    if (mode !== "server" || document.hidden || tabHidden()) return;
    let v;
    try {
      const r = await fetch(base() + "/versions", { cache: "no-store" });
      // 這篇已經不在文獻庫裡了（別處刪的）：連續兩次都是 404 才算，請外殼把這個分頁收掉
      if (r.status === 404) { if (++missing >= 2 && PR.docMissing) PR.docMissing(); return; }
      missing = 0;
      v = await r.json();
      if (PR.store.status === "offline") flush();
    } catch (e) {
      if (!outbox.length) setStatus("offline", PR.t("未连上本地服务（只读）"));
      return;
    }
    const changed = [];
    for (const name of ["paper", "discussion", "layout", "reader", "job"]) if (v[name] && v[name] !== S.versions[name]) changed.push(name);
    if (!changed.length) return;
    for (const name of changed) {
      if (name === "reader" && (flushing || outbox.length)) continue; // 自己正在写，等写完
      const d = await (await fetch(base() + "/part/" + name, { cache: "no-store" })).json();
      S.versions[name] = d.version;
      if (name === "reader") { serverReader = d.data; rebuildReader(); } else S[name] = d.data || {};
    }
    if (changed.includes("paper")) { const ov = (S.item || {}).meta_override || {}; for (const [k, val] of Object.entries(ov)) if (val) S.paper.meta[k] = val; }
    PR.emit("remote", changed);
  }
  PR.poll = poll;
  PR.startPolling = function () {
    if (mode !== "server") return;
    setInterval(poll, 2500);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) poll(); });
    window.addEventListener("focus", poll);
    window.addEventListener("online", flush);
  };

  window.addEventListener("beforeunload", (e) => {
    if (mode !== "server") return;
    if (PR.saveProgressSoon) PR.saveProgressSoon.flush();  // 讀到哪頁：關掉前立刻記下來
    if (outbox.some((o) => o.op !== "progress")) { flush(true); e.preventDefault(); e.returnValue = ""; }
    else if (outbox.length) flush(true);
  });
  // 外殼關掉這個分頁（iframe 被拿掉）：只會有 pagehide
  window.addEventListener("pagehide", () => { if (mode === "server") { if (PR.saveProgressSoon) PR.saveProgressSoon.flush(); if (outbox.length) flush(true); } });
  // App 切到背景、視窗藏起來（Mac 上關視窗常常是這樣）：進度也先送出去
  if (document.addEventListener) document.addEventListener("visibilitychange", () => { if (document.hidden && mode === "server") { if (PR.saveProgressSoon) PR.saveProgressSoon.flush(); if (outbox.length) flush(true); } });

  /* 让模型做事（回答问题、重译一段）：交给服务的小任务队列 */
  PR.ask = async function (kind, body) {
    const job = await PR.api(base() + "/" + kind, { method: "POST", body });
    PR.emit("job-started", job);
    const t = setInterval(async () => {
      const list = (await PR.api("/api/jobs?pid=" + encodeURIComponent(PR.pid))).jobs;
      const j = list.find((x) => x.id === job.id);
      if (!j || ["done", "error"].includes(j.state)) {
        clearInterval(t);
        await poll();
        PR.emit("job-finished", j || job);
      }
    }, 2000);
    return job;
  };

  /* ---------- 导出 ---------- */
  PR.exportOps = function () {
    const ops = [];
    for (const [block, e] of Object.entries(S.reader.edits || {})) if (e.zh != null) ops.push({ op: "edit", block, zh: e.zh, base: e.base, at: e.at });
    for (const n of Object.values(S.reader.notes || {})) ops.push({ op: "note", note: n, at: n.updated });
    if ((S.reader.paper_note || {}).body) ops.push({ op: "paper_note", body: S.reader.paper_note.body, at: S.reader.paper_note.at });
    for (const [page, pn] of Object.entries(S.reader.page_notes || {})) if (pn && (pn.body || pn.star)) ops.push(Object.assign({ op: "page_note", page: +page, body: pn.body || "", at: pn.at }, pn.star ? { star: true } : {}));
    return { paper: PR.paperKey, exported: PR.nowIso(), ops };
  };
})(window.PR);
