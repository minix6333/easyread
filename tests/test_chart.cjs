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
test("千分位是一個數，不是好幾個；單位不一樣先換算再比", () => {
  const PR = load(), v = (src) => plain(PR.chartParse(src).rows.map((r) => r.vals.map((x) => x && x.v))), s = (src) => plain(PR.chartParse(src).rows.map((r) => r.vals[0].s));
  assert.deepEqual(v("bar 張數\nImageNet: 1,281,167\nCIFAR-10: 60,000\nBSD400: 400"), [[1281167], [60000], [400]]); assert.deepEqual(s("bar 張數\nImageNet: 1,281,167\nBSD400: 400"), ["1,281,167", "400"]);
  assert.deepEqual(v("bar 參數量\nA: 26.1M\nB: 800K *\nC: 1.2B"), [[26.1e6], [8e5], [1.2e9]]); assert.deepEqual(v("bar 參數量\nA: 26.1M\nB: 4.3 M"), [[26.1], [4.3]], "單位一樣：照原本的數字"); assert.deepEqual(v("bar 張數\nA: 3.5 萬\nB: 900"), [[35000], [900]]);
  assert.deepEqual(v("bar 延遲\nA: 12 ms\nB: 30 ms"), [[12], [30]]); assert.deepEqual(v("bar 大小\nA: 30 MB\nB: 900 KB"), [[30e6], [9e5]]); assert.deepEqual(v("bar t\nA: 1e-4\nB: 2e-3"), [[0.0001], [0.002]]);
  assert.deepEqual(v("line t\nx: 1, 2, 3\nA: 100,200,300"), [[100, 200, 300]], "橫軸三個點：逗號是分隔"); assert.deepEqual(v("line t\nx: 1, 2\nA: 1,200, 1,350"), [[1200, 1350]], "橫軸兩個點：是千分位"); assert.deepEqual(v("line t\nA: 1,200, 1,350, 1,400"), [[1200, 1350, 1400]]);
});
test("一個名稱好幾個數值：一欄一組，不會只畫第一個", () => {
  const PR = load(), h = PR.chartHtml("bar 兩個指標\nx: PSNR, SSIM\nA: 29.1, 0.91\nB: 20.5, 0.55 *"); assert.equal((h.match(/class="ch-col"/g) || []).length, 2); assert.match(h, /<em>PSNR<\/em>/); assert.match(h, /<b>0\.55<\/b>/); assert.equal((h.match(/ch-r star/g) || []).length, 2);
  assert.doesNotMatch(PR.chartHtml("bar t\nA: 1\nB: 3"), /ch-cols/);
});
test("圖表編號：章節編號、國字、範圍；別份文件的不在這裡猜", () => {
  const PR = load(), k = PR.figKey, items = [{ label: "圖 3-1", page: 1 }, { label: "圖 3-5", page: 2 }, { label: "Figure 4", page: 3 }, { label: "圖一", page: 4 }];
  assert.deepEqual(["Figure 2", "圖二", "圖 3-5", "圖3.5", "表 4-2", "Table VIII", "Table A.1", "圖十二", "圖一般來說", "隨便"].map(k), ["f2", "f2", "f3.5", "f3.5", "t4.2", "t8", "ta.1", "f12", "", ""]);
  assert.deepEqual(["圖 3-5", "圖3-1", "Figures 4-6", "圖 1", "圖 9"].map((n) => (PR.figPick(items, n) || {}).page), [2, 1, 3, 4, undefined]);
  assert.match(PR.figHtml("D3 Figure 2"), /class="md-orig wait"[^>]* data-many/);
});
