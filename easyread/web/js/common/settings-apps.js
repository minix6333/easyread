/* 設定 →「外部 AI」：電腦上的 AI App（ChatGPT／Codex、Claude、Cursor、Claude Code）連到 FOLI 之後，回答時讀得到正在看的文件、
   能搜尋文獻庫、把回答存成筆記、請 FOLI 翻頁（後端 mcp_setup.py 改它們的設定，mcp_server.py 是它們連進來的那個伺服器）。
   也說一下右邊外部工具欄裡的 AI 網頁怎麼用（dock-ai.js）。連接、拿掉都是讀者按了才做，做之前說清楚會改哪個檔案。 */
(function (PR) {
  "use strict";
  let busy = "";
  const state = () => PR.settingsState;
  const redraw = () => { if (state().tab === "apps") PR.settingsRender(); };
  const TINT = { codex: "#10a37f", claude: "#d97757", cursor: "#3b3f46", "claude-code": "#c46f4f" };
  // 方塊：品牌色＋一個字母或圖示（不跟系統拿 App 圖示：有時候只拿得到空白的通用圖示，反而認不出來）
  const MARK = { codex: "G", claude: "C", cursor: PR.icon("cursor", "sm"), "claude-code": PR.icon("l-terminal", "sm") };
  const iconOf = (t) => '<i class="ltr" style="--tint:' + (TINT[t.id] || "#6b7280") + '">' + (MARK[t.id] || PR.esc(t.name.charAt(0))) + "</i>";
  async function load(s) {
    if (s.mcpLoading) return;
    s.mcpLoading = true; s.mcpError = "";
    try { s.mcp = await PR.api("/api/mcp"); } catch (e) { s.mcpError = e.message; } finally { s.mcpLoading = false; redraw(); }
  }
  function row(t) {
    const status = t.connected ? PR.t("已連線，請重新啟動 {name}", { name: t.name }) : t.installed ? PR.t("未連線") : PR.t("未安裝");
    const btn = t.connected
      ? '<button class="btn sm line" data-mcp="disconnect" data-id="' + PR.esc(t.id) + '"' + (busy ? " disabled" : "") + ">" + PR.t("移除") + "</button>"
      : '<button class="btn sm accent" data-mcp="connect" data-id="' + PR.esc(t.id) + '"' + (busy || !t.installed ? " disabled" : "") + ">" + (busy === t.id ? PR.t("連接中…") : PR.t("連接")) + "</button>";
    return '<div class="ai-app' + (t.installed ? "" : " off") + (t.connected ? " on" : "") + '">' + iconOf(t) +
      '<div class="ai-app-body"><b>' + PR.esc(t.name) + '</b><span title="' + PR.esc(t.path) + '">' + PR.esc(status) + "</span></div>" + btn + "</div>";
  }
  PR.settingsTabs.apps = {
    render(s) {
      if (!s.mcp && !s.mcpLoading && !s.mcpError) load(s);
      const list = (s.mcp && s.mcp.targets) || [];
      return '<div class="apps-settings">' +
        '<p class="set-lead">' + PR.t("連線後，應用程式可讀取目前文件與選取內容、搜尋文獻庫、儲存筆記並切換頁面。") + "</p>" +
        (s.mcpError ? '<p class="bad">' + PR.esc(s.mcpError) + "</p>" : "") +
        '<h4 class="set-h">' + PR.t("電腦上的 AI App") + "</h4>" +
        (list.length ? '<div class="ai-apps">' + list.map(row).join("") + "</div>" : '<p class="hint">' + (s.mcpLoading ? PR.t("搜尋 AI 應用程式中…") : "") + "</p>") +
        '<h4 class="set-h">' + PR.t("外部 AI 側欄") + '</h4><ul class="ai-notes"><li>' +
        PR.t("在 ChatGPT、Claude、Gemini 提問時會附上目前頁面，詢問整份文件時附上 PDF。可由迴紋針變更附件。") + "</li><li>" +
        PR.t("點選回答中的頁碼可前往該頁；選取回答內容後按右鍵可儲存為筆記。") + "</li><li>" +
        PR.t("在 ChatGPT 或 Claude 建立名為「FOLI」的專案後，新對話會自動加入該專案。") + "</li><li>" +
        PR.t("游標移至回答可加入書籤或儲存為筆記；選取文字後可在浮動視窗繼續提問。") + "</li><li>" +
        PR.t("僅在送出提問時傳送目前頁面，同一段對話不會重複傳送。") + "</li></ul></div>";
    },
    async click(e, s) {
      const b = e.target.closest("[data-mcp]");
      if (!b || b.disabled || busy) return !!b;
      const t = ((s.mcp && s.mcp.targets) || []).find((x) => x.id === b.dataset.id);
      if (!t) return true;
      const on = b.dataset.mcp === "connect";
      if (on && !(await PR.confirm({ title: PR.t("允許 {name} 連線到 FOLI", { name: t.name }), at: b, ok: PR.t("連接"),
        body: (t.id === "claude-code" ? PR.t("將透過 claude 指令新增 foli MCP 伺服器。") : PR.t("將在 {path} 新增 foli MCP 伺服器，並事先備份設定檔。", { path: t.path })) +
          "\n" + PR.t("變更後請重新啟動 {name}。", { name: t.name }) }))) return true;
      busy = t.id; redraw();
      try {
        s.mcp = await PR.api("/api/mcp", { method: "POST", body: { do: on ? "connect" : "disconnect", id: t.id } });
        PR.toast(on ? PR.t("已連線，請重新啟動 {name}", { name: t.name }) : PR.t("已移除"), null, 3500);
      } catch (err) { PR.toast(PR.esc(err.message), null, 5000); }
      finally { busy = ""; redraw(); }
      return true;
    },
  };
})(window.PR);
