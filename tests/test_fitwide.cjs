// 寬公式縮放（render.js 的 fitWide）：只量看得到的段落，還沒捲到的等瀏覽器有空再量，直接跳過去的那一段先做。
//   node --test tests/test_fitwide.cjs
// 以前一次把整篇的公式都量過：兩百條公式的論文，開關一次側欄就卡五六十毫秒。
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), path = require("path"), vm = require("vm");

/* blocks：[{ id, seen, need }]，每段一條公式；need 是公式本來多寬，版心寬 600 */
function page(blocks, width = 600) {
  const read = [], idle = [], on = {};
  const nodes = blocks.map((b) => {
    const blk = { id: "b-" + b.id, seen: b.seen, contains: (x) => x.blk === blk, matches: (s) => s === ".blk" };
    const inner = { style: { fontSize: "" }, get scrollWidth() { read.push(b.id); return b.need; } };
    blk.box = { blk, firstElementChild: inner, isConnected: true, closest: () => blk, classList: { contains: () => false }, get clientWidth() { read.push(b.id); return page.width; } };
    return blk;
  });
  page.width = width;
  const paper = {};
  const PR = {
    state: {}, on() {}, emit() {}, t: (s) => s, esc: String,
    $: () => paper, $$: (_sel, root) => (root === paper ? nodes.map((n) => n.box) : [root.box]),
    unseen: (blk) => !blk.seen,
  };
  const window = { PR, innerWidth: 1400, requestIdleCallback: (f) => idle.push(f) };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../easyread/web/js/reader/render.js"), "utf8"), {
    window, performance, Map, WeakMap, setTimeout,
    getComputedStyle: () => ({ fontSize: "21px", fontFamily: "Geist" }),
    document: { addEventListener: (ev, f) => { on[ev] = f; }, getElementById: () => null, createElement: () => ({}) },
  });
  return {
    PR, nodes, read,
    size: (i) => nodes[i].box.firstElementChild.style.fontSize,
    drain: () => { while (idle.length) idle.shift()(); },
    reveal: (i) => { nodes[i].seen = true; on.contentvisibilityautostatechange({ skipped: false, target: nodes[i] }); },
    width: (w) => { page.width = w; },
  };
}

test("看得到的馬上縮，沒捲到的先不碰，有空再做", () => {
  const p = page([{ id: "a", seen: true, need: 800 }, { id: "z", seen: false, need: 900 }]);
  p.PR.fitWide();
  assert.match(p.size(0), /%$/);
  assert.equal(p.size(1), "");
  assert.ok(!p.read.includes("z"), "還沒捲到的段落被量了");
  p.drain();
  assert.match(p.size(1), /%$/);
});

test("直接跳到還沒輪到的那一段：一露出來就先做它", () => {
  const p = page([{ id: "a", seen: true, need: 500 }, { id: "y", seen: false, need: 900 }, { id: "z", seen: false, need: 900 }]);
  p.PR.fitWide();
  p.reveal(2);
  assert.match(p.size(2), /%$/);
  assert.equal(p.size(1), "");
  p.drain();
  assert.match(p.size(1), /%$/);
});

test("版心變寬：縮過的放回來；放得下的不縮", () => {
  const p = page([{ id: "a", seen: true, need: 800 }, { id: "b", seen: false, need: 400 }]);
  p.PR.fitWide(); p.drain();
  assert.match(p.size(0), /%$/);
  assert.equal(p.size(1), "");
  p.width(900);
  p.PR.fitWide(); p.drain();
  assert.equal(p.size(0), "");
});

test("只重畫一段：就算還沒捲到也馬上做，不影響排隊的", () => {
  const p = page([{ id: "a", seen: true, need: 500 }, { id: "y", seen: false, need: 900 }, { id: "z", seen: false, need: 900 }]);
  p.PR.fitWide();
  p.PR.fitWide(p.nodes[1]);
  assert.match(p.size(1), /%$/);
  assert.equal(p.size(2), "");
  p.drain();
  assert.match(p.size(2), /%$/);
});
