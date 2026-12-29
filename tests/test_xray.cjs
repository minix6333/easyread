// 透視：以前和這篇的步驟怎麼對（xray.js）、地鐵圖的位置和路線（metro.js）。  node --test tests/test_xray.cjs
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const PR = {}, ctx = { window: { PR }, document: {}, Math }; vm.createContext(ctx); for (const f of ["xray", "metro"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "../easyread/web/js/common", f + ".js"), "utf8"), ctx);
const J = (x) => JSON.parse(JSON.stringify(x));
test("步驟：一樣的留著、沒了的拿掉、多的是新的；標了 new 的就算同名也是新的", () => {
  assert.deepEqual(J(PR.stepDiff([{ t: "切圖" }, { t: "抽 特徵" }, { t: "投票" }], [{ t: "切圖" }, { t: "抽特徵" }, { t: "用 RL 挑", new: true }])), { keep: [[0, 0], [1, 1]], gone: [2], fresh: [2] });
  assert.deepEqual(J(PR.stepDiff([{ t: "分類" }], [{ t: "分類", new: true }])), { keep: [], gone: [0], fresh: [0] });
});
const W = (o) => Object.fromEntries(Object.entries(o).map(([k, y]) => [k, { id: k, t: k, y }]));
const F = () => ({ works: W({ a: 2016, b: 2018, c: 2018, d: 2020, e: 2017, g: 2021, h: 2015, i: 2022 }), me: { y: 2023 }, here: [2], lines: [{ st: [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }] }, { st: [{ id: "e" }, { id: "b" }, { id: "g" }] }, { st: [{ id: "h" }, { id: "i" }] }] });
test("地鐵圖：越晚越右、每條線一列、同一年錯開、轉乘站只有一個", () => {
  const L = PR.metroLayout(F()), at = Object.fromEntries(L.st.map((s) => [s.id, s])); assert.equal(L.st.length, 9); assert.deepEqual(J(at.b.lines), [0, 1]);
  for (const [p, q] of [["h", "a"], ["a", "e"], ["e", "b"], ["b", "c"], ["c", "d"], ["d", "g"], ["g", "i"], ["i", "me"]]) assert.ok(at[p].x < at[q].x, p + "<" + q);
  assert.equal(new Set(L.lines.map((l) => l.y)).size, 3); for (const l of L.lines) for (let i = 1; i < l.pts.length; i++) assert.ok(l.pts[i][0] >= l.pts[i - 1][0], "線往回走");
  const pos = L.st.map((s) => s.x + "," + s.y); assert.equal(new Set(pos).size, pos.length); assert.deepEqual(J(at.me.lines), [2]); assert.ok(L.lines[2].pts.some((p) => p[0] === at.me.x && p[1] === at.me.y));
});
test("這一篇接兩條線：站在兩條線中間；後來的論文在它右邊", () => { const f = F(); f.here = [0, 1]; f.works.g.y = 2024; const L = PR.metroLayout(f), at = Object.fromEntries(L.st.map((s) => [s.id, s])); assert.equal(at.me.lines.length, 2); const ys = at.me.lines.map((i) => L.lines[i].y); assert.equal(at.me.y, (ys[0] + ys[1]) / 2); assert.equal(Math.abs(ys[0] - ys[1]), 112); assert.ok(at.g.x > at.me.x); });
test("路線：直的就是直線，換列轉四十五度、轉角是圓的，沒有壞掉的數字", () => { assert.equal(PR.metroPath([[0, 0], [100, 0]]), "M0 0L100.0 0.0"); const d = PR.metroPath([[0, 0], [200, 100], [320, 100]]); assert.match(d, /Q/); assert.doesNotMatch(d, /NaN|undefined|Infinity/); assert.doesNotMatch(PR.metroPath([[0, 0], [20, 112], [20, 112]]), /NaN/); });
test("換列的地方夠寬，轉得出四十五度", () => { const L = PR.metroLayout(F()), at = Object.fromEntries(L.st.map((s) => [s.id, s])); for (const ids of [["a", "b"], ["e", "b"], ["b", "g"]]) { const [p, q] = ids.map((i) => at[i]); assert.ok(q.x - p.x >= Math.abs(q.y - p.y), ids.join()); } for (const y of L.years) assert.ok(L.st.some((s) => s.year === y.y && s.x === y.x), String(y.y)); });
