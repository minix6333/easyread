/* 和這台電腦上的 FOLI 說話（http://127.0.0.1:47865）。程式沒開也沒關係：看、畫、寫都在瀏覽器裡；
   要用 AI、加入文獻庫時才需要它。連不連得上先記幾秒，不要每個動作都去敲門。 */
const DEF = "http://127.0.0.1:47865";
let base = DEF, info = null, at = 0, asking = null;
chrome.storage.local.get("base").then((r) => { if (r.base) base = r.base; });
chrome.storage.onChanged.addListener((c) => { if (c.base) { base = c.base.newValue || DEF; info = null; at = 0; } });

export const app = () => info;
export const where = () => base;
export async function hello(force) {
  if (!force && Date.now() - at < (info ? 5000 : 2500)) return info;
  if (asking) return asking;
  asking = (async () => {
    const was = !!info;
    try {
      const st = await chrome.storage.local.get("base");
      base = st.base || DEF;
      const r = await fetch(base + "/api/web/hello?v=" + chrome.runtime.getManifest().version + "&b=" + (/Edg\//.test(navigator.userAgent) ? "Edge" : "Chrome"), { cache: "no-store", signal: AbortSignal.timeout(1500) });
      const d = r.ok ? await r.json() : null;
      info = d && d.app === "foli" ? d : null;
    } catch (e) { info = null; }
    at = Date.now();
    asking = null;
    if (was !== !!info) for (const f of subs) f(info);
    return info;
  })();
  return asking;
}
const subs = new Set();
export const onChange = (f) => subs.add(f);

export class Off extends Error { constructor() { super("FOLI_OFF"); this.code = "off"; } }
/* 打給 FOLI：帶權杖；權杖過期（程式重開過）就重新問好再試一次 */
export async function call(path, init = {}, again) {
  if (!(await hello(!info))) throw new Off();
  const h = new Headers(init.headers || {});
  h.set("X-Token", info.token);
  let r;
  try { r = await fetch(base + path, Object.assign({}, init, { headers: h })); } catch (e) {
    if (init.signal && init.signal.aborted) throw e;
    info = null; at = 0;
    throw new Off();
  }
  if (r.status === 403 && !again) { await hello(true); return call(path, init, true); }
  return r;
}
export async function json(path, body, init) {
  const r = await call(path, Object.assign(body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, init || {})), d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "HTTP " + r.status);
  return d;
}
