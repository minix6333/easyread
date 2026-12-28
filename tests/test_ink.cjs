// 在頁面上畫（reader/ink.js）的純函式：筆跡怎麼存、怎麼抽稀、認形狀、擦到哪一筆。  node --test tests/test_ink.cjs
const test = require("node:test"), assert = require("node:assert/strict");
globalThis.PR = { esc: (s) => String(s), t: (s) => s };
globalThis.window = globalThis;
require("../easyread/web/vendor/freehand.js");
require("../easyread/web/js/reader/ink.js");
const PR = globalThis.PR, wobble = (i, k) => Math.sin(i * 1.7) * k;

test("一筆存成字串再讀回來：位置不變、壓力差不多；比 JSON 短很多", () => {
  const pts = Array.from({ length: 60 }, (_, i) => [1000 + i * 37, 5000 - i * 21 + (i % 3), 0.3 + (i % 5) / 10]);
  const s = PR.inkPack(pts), back = PR.inkUnpack(s);
  assert.equal(back.length, 60);
  back.forEach((p, i) => { assert.equal(p[0], pts[i][0]); assert.equal(p[1], pts[i][1]); assert.ok(Math.abs(p[2] - pts[i][2]) < 0.02); });
  assert.ok(s.length < JSON.stringify(pts).length * 0.55, s.length + " / " + JSON.stringify(pts).length);
  assert.deepEqual(PR.inkUnpack(""), []);
});

test("抽稀：直線只留頭尾，轉彎的地方留著", () => {
  const line = Array.from({ length: 80 }, (_, i) => [i * 20, 300, 0.5]);
  assert.equal(PR.inkSimplify(line, 5).length, 2);
  const corner = line.concat(Array.from({ length: 80 }, (_, i) => [1580, 300 + i * 20, 0.5])), out = PR.inkSimplify(corner, 5);
  assert.ok(out.length <= 4 && out.some(([x, y]) => x === 1580 && y === 300), JSON.stringify(out));
});

test("停住不放認形狀：歪的線變直、手畫的圈是圓、方框是方、三角是三角；亂畫的不動", () => {
  const seg = (a, b, n, k) => Array.from({ length: n }, (_, i) => [a[0] + (b[0] - a[0]) * i / n + wobble(i, k), a[1] + (b[1] - a[1]) * i / n + wobble(i + 3, k)]);
  const line = PR.inkShape(seg([1000, 1000], [4000, 1090], 40, 14));
  assert.equal(line.t, "line");
  assert.equal(line.p[1][1], line.p[0][1], "差一點點的水平線要放平");
  const circle = Array.from({ length: 60 }, (_, i) => [3000 + 900 * Math.cos(i / 60 * 6.2) + wobble(i, 25), 3000 + 700 * Math.sin(i / 60 * 6.2) + wobble(i + 1, 25)]);
  assert.equal(PR.inkShape(circle).t, "oval");
  const rect = [].concat(seg([1000, 1000], [3000, 1000], 20, 20), seg([3000, 1000], [3000, 2200], 20, 20), seg([3000, 2200], [1000, 2200], 20, 20), seg([1000, 2200], [1000, 1060], 20, 20));
  assert.equal(PR.inkShape(rect).t, "rect");
  const tri = [].concat(seg([2000, 1000], [3200, 3000], 24, 12), seg([3200, 3000], [800, 3000], 24, 12), seg([800, 3000], [1960, 1060], 24, 12));
  assert.equal(PR.inkShape(tri).t, "tri");
  assert.equal(PR.inkShape(Array.from({ length: 50 }, (_, i) => [1000 + i * 40, 2000 + Math.sin(i / 4) * 500])), null);
  assert.equal(PR.inkShape([[0, 0], [5, 5]]), null);
});

test("擦得到碰到的那一筆，旁邊的不動", () => {
  const p = [[0, 0], [1000, 0]];
  assert.ok(PR.inkHit(p, 500, 40, 50));
  assert.ok(!PR.inkHit(p, 500, 90, 50));
  assert.ok(!PR.inkHit(p, 1100, 0, 50));
  assert.ok(PR.inkHit([[10, 10]], 30, 10, 25));
});

test("外框含筆的粗細；印章用它的大小", () => {
  assert.deepEqual(PR.inkBox([{ t: "rect", w: 20, p: PR.inkPack([[100, 100], [500, 300]]) }]), [90, 90, 510, 310]);
  assert.deepEqual(PR.inkBox([{ t: "stamp", k: "star", w: 200, p: PR.inkPack([[1000, 1000]]) }, { t: "pen", w: 10, p: PR.inkPack([[2000, 50], [2100, 90]]) }]), [900, 45, 2105, 1100]);
});

test("每一種筆都畫得出東西", () => {
  const p = PR.inkPack([[100, 100, 0.5], [400, 300, 0.7], [900, 200, 0.4]]);
  for (const t of ["pen", "mark", "line", "arrow", "rect", "oval", "tri"]) assert.match(PR.inkSvg([{ t, c: "blue", w: 20, p }]), /class="ik (pen|mark|shape) c-blue"[^>]* d="M[\d.-]+/, t);
  for (const [k] of PR.INK_STAMPS) assert.match(PR.inkSvg([{ t: "stamp", k: k === "num" ? "num:3" : k, c: "red", w: 300, p }]), /class="ik stamp c-red"/, k);
});
