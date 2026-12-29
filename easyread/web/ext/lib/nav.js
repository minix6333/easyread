/* 什麼時候用 FOLI 打開：網址看得出是 PDF 的，連網站都還沒問就直接換成 FOLI 的閱讀頁（所以點下去馬上開）；
   網址看不出來、伺服器回說是 PDF 的，收到回答的那一刻換。使用者可以整個關掉、某個網站不要、這一次用瀏覽器原本的。 */
const VIEW = () => chrome.runtime.getURL("open") + "?";
const PDF = ["^https?://[^?#]+\\.pdf(\\?.*)?$", "^https?://(www\\.|export\\.)?arxiv\\.org/pdf/.+", "^https?://openreview\\.net/(pdf|attachment)\\?.+", "^https?://dl\\.acm\\.org/doi/(pdf|pdfdirect)/.+",
  "^https?://[a-z0-9.-]*(onlinelibrary\\.wiley\\.com|tandfonline\\.com|sagepub\\.com|pubs\\.acs\\.org)/doi/(pdf|pdfdirect)/.+", "^https?://[a-z0-9.-]*hal\\.science/.+/document$"];
export async function settings() { const s = await chrome.storage.local.get(["auto", "skip", "chips", "embed"]); return { auto: s.auto !== false, skip: s.skip || [], chips: s.chips !== false, embed: s.embed || [] }; }

export async function apply() {
  const s = await settings(), old = await chrome.declarativeNetRequest.getDynamicRules(), rules = [];
  if (s.auto) {
    const common = { resourceTypes: ["main_frame"], requestMethods: ["get"], ...(s.skip.length ? { excludedRequestDomains: s.skip } : {}) };
    PDF.forEach((re, i) => rules.push({ id: 10 + i, priority: 10, action: { type: "redirect", redirect: { regexSubstitution: VIEW() + "\\0" } }, condition: { ...common, regexFilter: re } }));
    // 網址看不出來的：看伺服器回的類型。說是附件（按下載按鈕）的不攔
    rules.push({ id: 40, priority: 5, action: { type: "redirect", redirect: { regexSubstitution: VIEW() + "\\0" } }, condition: { ...common, regexFilter: "^https?://.*", responseHeaders: [{ header: "content-type", values: ["application/pdf*", "application/x-pdf*"] }], excludedResponseHeaders: [{ header: "content-disposition", values: ["*attachment*"] }] } });
  }
  try { await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: old.map((r) => r.id), addRules: rules }); }
  catch (e) {  // 舊一點的瀏覽器不認得看回應標頭的條件：少那一條
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: old.map((r) => r.id), addRules: rules.filter((r) => !r.condition.responseHeaders) });
  }
}
/* 這一次用瀏覽器原本的檢視器：這個分頁放行一條，八秒後收掉 */
let pass = 1000;
export async function native(tabId, url) {
  const id = ++pass;
  await chrome.declarativeNetRequest.updateSessionRules({ addRules: [{ id, priority: 100, action: { type: "allow" }, condition: { resourceTypes: ["main_frame"], tabIds: [tabId], regexFilter: "^https?://.*" } }] });
  await chrome.tabs.update(tabId, { url });
  setTimeout(() => chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [id] }).catch(() => {}), 8000);
}
/* 外部 AI 的網站放得進閱讀頁右邊那一欄：只有擴充功能自己的頁面嵌它們時，才拿掉「不准被嵌」的標頭；平常開那些網站完全不動。
   登入頁不在裡面（帳號密碼要在看得到網址的一般分頁輸入）；說了不給嵌的（Claude）也不在，開在旁邊的視窗（page/webview.js）。 */
const AI_SITES = ["chatgpt.com", "gemini.google.com", "aistudio.google.com", "notebooklm.google.com", "www.perplexity.ai", "perplexity.ai", "copilot.microsoft.com", "chat.deepseek.com", "grok.com", "poe.com", "chat.mistral.ai", "www.kimi.com", "kimi.com", "chat.qwen.ai"];
const NEVER = /(^|\.)(accounts\.google\.com|auth\.openai\.com|login\.[a-z.]+|signin\.[a-z.]+|claude\.ai|paypal\.com)$|bank/i;
export async function embeds() {
  const extra = (await chrome.storage.local.get("embed")).embed || [], old = (await chrome.declarativeNetRequest.getSessionRules()).filter((r) => r.id < 1000).map((r) => r.id);
  await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: old, addRules: [{ id: 1, priority: 1, action: { type: "modifyHeaders", responseHeaders: ["x-frame-options", "content-security-policy"].map((header) => ({ header, operation: "remove" })) },
    condition: { resourceTypes: ["sub_frame"], initiatorDomains: [chrome.runtime.id], requestDomains: [...new Set([...AI_SITES, ...extra])] } }] });
}
/* 自己加進那一欄的網站 */
export async function allowEmbed(host) {
  if (!host || NEVER.test(host) || AI_SITES.includes(host)) return { ok: !NEVER.test(host || "") };
  const extra = (await chrome.storage.local.get("embed")).embed || [];
  if (!extra.includes(host)) { await chrome.storage.local.set({ embed: [...extra, host].slice(-40) }); await embeds(); }
  return { ok: true };
}
