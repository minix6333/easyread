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
