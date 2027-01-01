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
