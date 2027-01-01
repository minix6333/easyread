// 回答裡的圖表（```chart）和論文原圖（```fig）：讀法、刻度、編號比對（js/common/chart.js、figview.js 的純函式）。  node --test tests/test_chart.cjs
const test = require("node:test"), assert = require("node:assert"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
function load() {
  const PR = { esc: (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"), t: (s) => s };
  for (const f of ["chart", "figview"]) vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../easyread/web/js/common", f + ".js"), "utf8"), { window: { PR }, performance: { now: () => 0 } });
  return PR;
}
const plain = (o) => JSON.parse(JSON.stringify(o));

test("長條：名稱、數值、強調", () => {
  const PR = load(), c = PR.chartParse("bar 各方法的平均 PSNR\ny: dB，越高越好\nPromptIR: 29.15\nAdaIR：30.20\nDRNet: 30.45 dB *\n沒有數字: 很好");
  assert.equal(c.type, "bar"); assert.equal(c.title, "各方法的平均 PSNR"); assert.equal(c.y, "dB，越高越好");
  assert.deepEqual(plain(c.rows), [{ name: "PromptIR", vals: [{ v: 29.15, s: "29.15" }], star: false }, { name: "AdaIR", vals: [{ v: 30.2, s: "30.20" }], star: false }, { name: "DRNet", vals: [{ v: 30.45, s: "30.45 dB" }], star: true }]);
});
test("折線：橫軸、缺的點、負數", () => {
  const PR = load(), c = PR.chartParse("line 準確率\nx: 1, 2, 3, 4\nPSP: 60, 66, -, 77 *\nPCB: 58%, 62%, −3, 71");
  assert.equal(c.type, "line"); assert.deepEqual(plain(c.x), ["1", "2", "3", "4"]);
  assert.deepEqual(plain(c.rows[0].vals.map((x) => x && x.v)), [60, 66, null, 77]); assert.deepEqual(plain(c.rows[1].vals.map((x) => x.v)), [58, 62, -3, 71]);
});
test("沒寫種類：看有幾個數值；折線只有一個點就改成長條", () => {
  const PR = load();
  assert.equal(PR.chartParse("A: 1, 2, 3\nB: 2, 3, 4").type, "line"); assert.equal(PR.chartParse("A: 1\nB: 2").type, "bar"); assert.equal(PR.chartParse("line 標題\nA: 1\nB: 2").type, "bar");
  assert.equal(PR.chartParse("隨便一段文字").rows.length, 0); assert.equal(PR.chartHtml("隨便一段文字"), "");
});
test("刻度是整齊的數字，涵蓋最小到最大", () => {
  const PR = load();
  for (const [a, b] of [[0, 77], [29.15, 30.45], [-3, 71], [0.001, 0.0093], [5, 5], [1200, 98000]]) {
    const t = PR.chartTicks(a, b, 4); assert.ok(t[0] <= a && t[t.length - 1] >= b, [a, b, t].join()); assert.ok(t.length >= 3 && t.length <= 8, [a, b, t].join());
  }
  assert.deepEqual(plain(PR.chartTicks(0, 77, 4)), [0, 20, 40, 60, 80]);
});
test("很接近的數值用點的圖，差很多的用長條；名稱裡的標籤不會變成 HTML", () => {
  const PR = load();
  assert.match(PR.chartHtml("bar t\nA: 29.15\nB: 30.45"), /ch-bars dots/); assert.doesNotMatch(PR.chartHtml("bar t\nA: 7\nB: 30"), /dots/);
  assert.doesNotMatch(PR.chartHtml("bar <img src=x>\n<b onclick=1>: 3\nB: 1"), /<img|<b onclick/);
  assert.match(PR.chartHtml("line t\nx: a, b, c\nP: 1, 2, 3 *\nQ: 3, 2, 1"), /class="ch-s fg1 star"/);
});
test("論文原圖：編號、怎麼看、伺服器補上的位置", () => {
  const PR = load(), o = PR.figParse("Figure 3\n看：從左上角開始\n@ad37837d88a6 3 0.0700,0.0600,0.9300,0.3900");
  assert.equal(o.name, "Figure 3"); assert.equal(o.look, "從左上角開始"); assert.deepEqual(plain(o.at), { id: "ad37837d88a6", page: 3, rect: [0.07, 0.06, 0.93, 0.39] });
  assert.equal(PR.figParse("Table II\n@x 3 1,2,3,4").at, null); assert.equal(PR.figParse("Table II\n@ad37837d88a6 3 0,0,1,9").at, null);
  assert.match(PR.figHtml("Figure 3\n@ad37837d88a6 3 0.07,0.06,0.93,0.39"), /page-003\.webp\?w=1600/);
});
