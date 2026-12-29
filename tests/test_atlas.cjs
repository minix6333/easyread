// 文獻地圖的排法（library/atlas.js）：同一群靠在一起、誰都不疊、每次都一樣。  node --test tests/test_atlas.cjs
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const PR = {}, ctx = { window: { PR }, Math }; vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(__dirname, "../easyread/web/js/library/atlas.js"), "utf8"), ctx);
const ids = Array.from({ length: 60 }, (_, i) => "d" + i), groups = [ids.slice(0, 18), ids.slice(18, 30), ids.slice(30, 39), ids.slice(39, 45), ids.slice(45, 48)].map((x) => ({ ids: x }));
const links = []; for (const g of groups) for (let i = 1; i < g.ids.length; i++) links.push([g.ids[i], g.ids[(i * 7) % i], 0.2]); links.push(["d0", "d20", 0.12], ["d31", "d5", 0.1]);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
test("每一份都有位置，兩兩不疊，數字都正常", () => {
  const { at } = PR.atlasLayout(ids, links, groups); assert.equal(Object.keys(at).length, 60);
  for (const x of ids) assert.ok(Number.isFinite(at[x][0]) && Number.isFinite(at[x][1]), x);
  for (let i = 0; i < 60; i++) for (let j = i + 1; j < 60; j++) assert.ok(dist(at[ids[i]], at[ids[j]]) > 62, ids[i] + " " + ids[j] + " " + dist(at[ids[i]], at[ids[j]]));
});
test("同一群的比別群的近：離自己那群的中心最近", () => {
  const { at, g } = PR.atlasLayout(ids, links, groups);
  for (const [k, gr] of groups.entries()) for (const x of gr.ids) { const own = dist(at[x], [g[k].x, g[k].y]); assert.ok(own <= g[k].r, x); for (let j = 0; j < 5; j++) if (j !== k) assert.ok(own < dist(at[x], [g[j].x, g[j].y]), x + " 比較靠近別群 " + j); }
});
test("同樣的資料排出來一樣；沒有連結、只有一份、空的都不會壞", () => {
  assert.deepEqual(JSON.stringify(PR.atlasLayout(ids, links, groups)), JSON.stringify(PR.atlasLayout(ids, links, groups)));
  assert.equal(Object.keys(PR.atlasLayout(["a"], [], []).at).length, 1); assert.equal(Object.keys(PR.atlasLayout([], [], []).at).length, 0);
  assert.equal(Object.keys(PR.atlasLayout(["a", "b"], [["a", "x", 1]], [{ ids: ["a", "x"] }]).at).length, 2);
});

test("名稱：大的一群先擺上面；小的碰到就換位置，都不行就先不顯示", () => {
  const g = (id, n, x, top, o) => Object.assign({ id, n, x, top, bottom: top + 120, half: 70, w: 90, h: 24 }, o || {});
  const out = PR.atlasTitles([g("a", 5, 100, 100), g("b", 9, 110, 100)], []);
  assert.deepEqual(Array.from(out.b), [0, 0]); assert.ok(out.a && (out.a[0] !== 0 || out.a[1] !== 0));  // 大的在原位，小的讓開
  const rect = (q, d) => { const cx = q.x + d[0], cy = q.top - 15 + d[1]; return [cx - 45, cy - 12, cx + 45, cy + 12]; }, A = rect(g("a", 5, 100, 100), out.a), B = rect(g("b", 9, 110, 100), out.b);
  assert.ok(A[2] <= B[0] || A[0] >= B[2] || A[3] <= B[1] || A[1] >= B[3]);
  const wall = []; for (let x = -100; x < 400; x += 20) for (let y = 0; y < 400; y += 20) wall.push([x, y, x + 18, y + 18]);
  assert.equal(PR.atlasTitles([g("c", 3, 100, 100)], wall).c, null);  // 整片都是封面：不要蓋上去
});
test("名稱：上面有封面就換到下面", () => {
  const out = PR.atlasTitles([{ id: "a", n: 2, x: 100, top: 100, bottom: 200, half: 45, w: 90, h: 24 }], [[60, 70, 140, 98]]);
  assert.equal(out.a[0], 0); assert.ok(out.a[1] > 100);
});
