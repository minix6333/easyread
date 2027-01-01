// 朗讀的播放器（js/common/voice.js）：唸到第幾個字的估計、卡片上哪些字要唸。  node --test tests/test_voice.cjs
const test = require("node:test"), assert = require("node:assert"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
function load() {
  const PR = { t: (s) => s, esc: (s) => String(s), ls: { get: (_k, d) => d, set() {} }, icon: () => "" };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../easyread/web/js/common/voice.js"), "utf8"), { window: { PR }, document: { addEventListener() {}, querySelectorAll: () => [] }, addEventListener() {}, setTimeout, clearTimeout });
  return PR;
}
test("每個字的時間由小到大、在聲音的長度裡面；長的字、逗號後面比較久", () => {
  const PR = load(), s = "We use a convolution, and then it works.", m = JSON.parse(JSON.stringify(PR.voice.marks(s, 4)));
  assert.equal(m.length, 8); assert.deepEqual(m.map(([i, n]) => s.slice(i, i + n)), s.split(" "));
  for (let i = 1; i < m.length; i++) assert.ok(m[i][2] > m[i - 1][2]); assert.ok(m[0][2] >= 0 && m[7][2] < 4);
  assert.ok(m[4][2] - m[3][2] > m[3][2] - m[2][2], "convolution, 比 a 久");
});
test("卡片只唸英文：音標、中文、記號不唸", () => {
  const PR = load();
  assert.equal(PR.voiceText("**ablation**\n\n/əbˈleɪʃən/"), "ablation"); assert.equal(PR.voiceText("The `model` works.\n\nIt is *fast*."), "The  model  works.. It is  fast .");
  assert.match(PR.voiceText("這裡的 attention 是什麼"), /^attention\s*$/); assert.equal(PR.voiceText("只有中文"), "");
});
/* 播放：假的 Audio、假的伺服器 */
function player(state) {
  const made = [], buses = []; class Au { constructor(u) { this.u = u; this.duration = 1; this.currentTime = 0; made.push(this); } play() { this.on = true; return Promise.resolve(); } pause() { this.on = false; } }
  class Bus { constructor() { this.sent = []; buses.push(this); } postMessage(m) { this.sent.push(m); } }
  const PR = { t: (s) => s, esc: (s) => String(s), ls: { get: (_k, d) => d, set() {} }, icon: () => "", toast() {}, emits: [], emit: (k) => PR.emits.push(k), asks: 0, api: async () => { PR.asks++; return { ...state }; } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../easyread/web/js/common/voice.js"), "utf8"), { window: { PR }, document: { addEventListener() {}, querySelectorAll: () => [] }, addEventListener() {}, setTimeout: () => 0, clearTimeout() {}, requestAnimationFrame: () => 0, cancelAnimationFrame() {}, Audio: Au, BroadcastChannel: Bus, URL: { createObjectURL: () => "blob:x", revokeObjectURL() {} }, fetch: async () => ({ ok: true, blob: async () => ({}) }), Date, Math, Map, Promise, String, Object, Array });
  return { PR, made, bus: buses[0] };
}
const settle = () => new Promise((r) => setImmediate(() => setImmediate(() => setImmediate(r))));
test("唸完和被停掉分得出來：朗讀不會因為按了單字的喇叭就跳到下一句", async () => {
  const { PR, made, bus } = player({ supported: true, ready: true }), ends = []; PR.voice.speak([{ t: "One.", en: true }], { end: (cut) => ends.push(cut) }); await settle(); assert.equal(made.length, 1); made[0].onended(); await settle(); assert.deepEqual(ends, [undefined]);
  PR.voice.speak([{ t: "Two.", en: true }], { end: (cut) => ends.push(cut) }); await settle(); PR.voice.speak([{ t: "word", en: true }], {}); await settle(); assert.deepEqual(ends, [undefined, true]);
  PR.voice.speak([{ t: "Three.", en: true }], { end: (cut) => ends.push(cut) }); await settle(); bus.onmessage({ data: "別的分頁" }); assert.deepEqual(ends, [undefined, true, true]);
});
test("別的視窗下載好語音：這裡也知道", async () => {
  const state = { supported: true, ready: false }, { PR, bus } = player(state); await PR.voice.refresh(); assert.equal(PR.voice.ready(), false); state.ready = true; bus.onmessage({ data: "ready" }); await settle(); assert.equal(PR.voice.ready(), true); assert.ok(PR.emits.includes("voice"));
});
