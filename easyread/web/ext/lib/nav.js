/* 什麼時候用 FOLI 打開：平常是 inplace.js 在那份 PDF 自己的分頁裡換，網址不變。只有一種要靠這裡：
   網址是 .pdf、網站卻說是「一般檔案」的，瀏覽器會直接下載、沒有頁面可以換——改開擴充功能自己的頁面。 */
const VIEW = () => chrome.runtime.getURL("open") + "?";
export async function settings() { const s = await chrome.storage.local.get(["auto", "skip", "chips", "embed"]); return { auto: s.auto !== false, skip: s.skip || [], chips: s.chips !== false, embed: s.embed || [] }; }

export async function apply() {
  const s = await settings(), old = await chrome.declarativeNetRequest.getDynamicRules(), rules = [];
  if (s.auto) {
    const common = { resourceTypes: ["main_frame"], requestMethods: ["get"], ...(s.skip.length ? { excludedRequestDomains: s.skip } : {}) };
    rules.push({ id: 41, priority: 5, action: { type: "redirect", redirect: { regexSubstitution: VIEW() + "\\0" } }, condition: { ...common, regexFilter: "^https?://[^?#]+\\.pdf(\\?.*)?$",
      responseHeaders: [{ header: "content-type", values: ["application/octet-stream*", "binary/octet-stream*", "application/x-pdf*", "application/download*"] }], excludedResponseHeaders: [{ header: "content-disposition", values: ["attachment*"] }] } });
  }
  try { await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: old.map((r) => r.id), addRules: rules }); }
  catch (e) {  // 舊一點的瀏覽器不認得看回應標頭的條件：少那一條
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: old.map((r) => r.id), addRules: rules.filter((r) => !r.condition.responseHeaders) });
  }
}
/* 外部 AI 的網站放得進側邊欄：只有擴充功能自己的頁面嵌它們時，才拿掉「不准被嵌」的標頭；平常開那些網站完全不動。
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
