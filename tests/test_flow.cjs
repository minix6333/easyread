// 回答裡的圖（```flow）：語法解析和排版（js/common/flow.js 的純函式）
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const src = (rel) => fs.readFileSync(path.join(__dirname, "../easyread/web/js", rel), "utf8");
function load() {
  const PR = { esc: (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"), t: (s) => s };
  vm.runInNewContext(src("common/flow.js"), { window: { PR } });
  return PR;
}
const size = () => ({ w: 80, h: 34 });
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test("節點形狀、文字、連線樣式", () => {
  const PR = load();
  const g = PR.flowParse('flowchart LR\n  A([開始]) --> B["f(x) = x^2"]\n  B -->|是| C{判斷}\n  C -.-> D[(資料庫)]\n  D ==> E(圓角<br>兩行)\n  E <--> A\n  E --- F');
  assert.equal(g.dir, "LR");
  assert.deepEqual(Object.keys(g.nodes), ["A", "B", "C", "D", "E", "F"]);
  assert.equal(g.nodes.A.shape, "pill");
  assert.equal(g.nodes.B.text, "f(x) = x^2");
  assert.equal(g.nodes.C.shape, "decision");
  assert.equal(g.nodes.D.shape, "db");
  assert.equal(g.nodes.E.text, "圓角\n兩行");
  assert.equal(g.nodes.F.text, "F");
  const e = (a, b) => g.edges.find((x) => x.from === a && x.to === b);
  assert.equal(e("B", "C").label, "是");
  assert.equal(e("C", "D").style, "dotted");
  assert.equal(e("D", "E").style, "thick");
  assert.equal(e("E", "A").both, true);
  assert.equal(e("E", "F").arrow, false);
});

test("連寫、& 併排、線中間的說明", () => {
  const PR = load();
  const g = PR.flowParse("graph TD\nA --> B --> C\nA & B --> D\nC -- 回饋 --> A");
  assert.equal(g.edges.length, 5);
  assert.ok(g.edges.some((x) => x.from === "B" && x.to === "D"));
  assert.equal(g.edges.find((x) => x.from === "C" && x.to === "A").label, "回饋");
});

test("架構圖：分組、巢狀、組內方向、連到分組", () => {
  const PR = load();
  const g = PR.flowParse("flowchart TD\n  in[輸入] --> enc\n  subgraph enc[編碼器]\n    direction LR\n    a[注意力] --> f[前饋]\n    subgraph inner[\"殘差 (x2)\"]\n      r[相加]\n    end\n  end\n  enc --> out[輸出]");
  assert.deepEqual(Object.keys(g.groups), ["enc", "inner"]);
  assert.equal(g.groups.enc.title, "編碼器");
  assert.equal(g.groups.enc.dir, "LR");
  assert.equal(g.groups.inner.parent, "enc");
  assert.equal(g.groups.inner.title, "殘差 (x2)");
  assert.equal(g.nodes.a.group, "enc");
  assert.equal(g.nodes.r.group, "inner");
  assert.ok(!g.nodes.enc, "分組的 id 不是節點");
  const L = PR.flowLayout(g, size);
  const G = L.groups.enc, inside = (p) => p.x >= G.x && p.y >= G.y && p.x + p.w <= G.x + G.w + 0.01 && p.y + p.h <= G.y + G.h + 0.01;
  assert.ok(inside(L.nodes.a) && inside(L.nodes.f) && inside(L.groups.inner) && inside(L.nodes.r));
  assert.ok(L.nodes.a.x + L.nodes.a.w <= L.nodes.f.x, "組內由左到右");
  assert.ok(L.nodes.in.y + L.nodes.in.h <= G.y && G.y + G.h <= L.nodes.out.y, "外層由上到下：輸入 → 編碼器 → 輸出");
  assert.ok(!overlap(L.nodes.in, G) && !overlap(L.nodes.out, G));
});

test("排版：照方向分排、同排不重疊、分支左右對稱", () => {
  const PR = load();
  const g = PR.flowParse("flowchart TD\nA --> B\nA --> C\nA --> D\nB --> E\nC --> E\nD --> E");
  const L = PR.flowLayout(g, size), n = L.nodes;
  assert.ok(n.A.y < n.B.y && n.B.y === n.C.y && n.C.y === n.D.y && n.D.y < n.E.y);
  assert.ok(!overlap(n.B, n.C) && !overlap(n.C, n.D));
  const cx = (p) => p.x + p.w / 2;
  assert.ok(Math.abs(cx(n.A) - cx(n.C)) < 1 && Math.abs(cx(n.E) - cx(n.C)) < 1, "上下游在中間那個的正上／正下方");
  assert.ok(Object.values(n).every((p) => p.x >= 0 && p.y >= 0 && p.x + p.w <= L.w + 0.01 && p.y + p.h <= L.h + 0.01));
  const lr = PR.flowLayout(PR.flowParse("flowchart LR\nA --> B --> C"), size).nodes;
  assert.ok(lr.A.x < lr.B.x && lr.B.x < lr.C.x && lr.A.y === lr.B.y);
});

/* 路徑 "M x y L… Q…" → 經過的點（轉角的控制點就是直角的頂點） */
const pts = (d) => Array.from(d.matchAll(/(?:M|L|Q)([-\d.]+) ([-\d.]+)(?: ([-\d.]+) ([-\d.]+))?/g)).map((m) => ({ x: +(m[3] || m[1]), y: +(m[4] || m[2]) }));
const crosses = (d, b) => { const q = pts(d); return q.some((p, i) => i && Math.max(Math.min(p.x, q[i - 1].x), b.x + 1) < Math.min(Math.max(p.x, q[i - 1].x), b.x + b.w - 1) + 0.01 && Math.max(Math.min(p.y, q[i - 1].y), b.y + 1) < Math.min(Math.max(p.y, q[i - 1].y), b.y + b.h - 1) + 0.01); };

test("跨排的線繞過中間的框；回頭的線走旁邊", () => {
  const PR = load();
  const g = PR.flowParse("flowchart TD\nA --> B --> C\nA --> C\nC -->|重來| A");
  const L = PR.flowLayout(g, size), via = L.routes["|A>C"], E = PR.flowEdges(g, L), e = (a, b) => E.find((x) => x.e.from === a && x.e.to === b);
  assert.equal(via.length, 1);
  assert.ok(via[0].x < L.nodes.B.x || via[0].x > L.nodes.B.x + L.nodes.B.w, "途經的點不在 B 的框裡");
  assert.ok(!crosses(e("A", "C").d, L.nodes.B), "A→C 沒有穿過 B");
  const back = e("C", "A");
  assert.ok(back.loop && back.mid.x > Math.max(...["A", "B", "C"].map((k) => L.nodes[k].x + L.nodes[k].w)) && !crosses(back.d, L.nodes.B), "回頭的線在所有框的外面");
  assert.equal(E.length, 4);
});

test("線走直角；同一個出發點共用主幹，不同來源的錯開", () => {
  const PR = load();
  const g = PR.flowParse("flowchart TD\nA --> C\nA --> D\nB --> D\nB --> E"), L = PR.flowLayout(g, size), E = PR.flowEdges(g, L), turn = (a, b) => { const q = pts(E.find((x) => x.e.from === a && x.e.to === b).d); return q.length > 2 ? q[1].y : null; };
  for (const x of E) { const q = pts(x.d); q.forEach((p, i) => i && assert.ok(Math.abs(p.x - q[i - 1].x) < 11 || Math.abs(p.y - q[i - 1].y) < 11, x.d)); assert.ok(x.len > 20); }
  const a = [turn("A", "C"), turn("A", "D")].filter((v) => v != null), b = [turn("B", "D"), turn("B", "E")].filter((v) => v != null);
  assert.equal(new Set(a.map(Math.round)).size, 1); assert.equal(new Set(b.map(Math.round)).size, 1);
  assert.ok(Math.abs(a[0] - b[0]) >= 3, "A 和 B 橫著走的那一段不在同一條線上");
  const m = PR.flowParse("flowchart TD\nA --> D\nB --> D\nC --> D"), M = PR.flowLayout(m, size), t = PR.flowEdges(m, M).map((x) => pts(x.d)).filter((q) => q.length > 2).map((q) => Math.round(q[1].y));
  assert.equal(new Set(t).size, 1, "三個接到同一個：在終點前併成一條");
  const side = PR.flowEdges(PR.flowParse("flowchart TD\nS --> A\nS --> B\nA --- B"), { nodes: { S: { x: 60, y: 0, w: 80, h: 34 }, A: { x: 0, y: 90, w: 80, h: 34 }, B: { x: 120, y: 90, w: 80, h: 34 } }, groups: {}, routes: {} }).find((x) => x.e.to === "B" && x.e.from === "A");
  assert.ok(side.d.startsWith("M80 107"), "同一排的兩個框從側邊連：" + side.d);
});

test("跨分組的連線（U-Net）：不壓到別的方塊；回頭的線挑沒有擋到的那一邊", () => {
  const PR = load(), names = ["W1", "W2", "W3", "U1", "U2", "U3"];
  const src = "subgraph enc\ndirection TD\nW1 --> W2 --> W3\nend\nsubgraph dec\ndirection TD\nU1 --> U2 --> U3\nend\nW3 --> U1\nW1 -.->|高頻| U3\nW2 -.->|高頻| U2";
  for (const dir of ["LR", "TD"]) {
    const g = PR.flowParse("flowchart " + dir + "\n" + src), L = PR.flowLayout(g, size), E = PR.flowEdges(g, L);
    for (const x of E) for (const k of names) if (k !== x.e.from && k !== x.e.to) assert.ok(!crosses(x.d, L.nodes[k]), dir + " " + x.e.from + "→" + x.e.to + " 壓到 " + k);
    const a = E.find((x) => x.e.from === "W1" && x.e.to === "U3").mid, b = E.find((x) => x.e.from === "W2" && x.e.to === "U2").mid; assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 20, dir + " 兩個說明沒有疊在一起");
  }
  const g = PR.flowParse("flowchart LR\nD --> F\nD --> E\nF --> G\nG --> F\nE --> H\nG --> H"), L = PR.flowLayout(g, size), x = PR.flowEdges(g, L).find((q) => q.loop);
  for (const k of ["D", "E", "H"]) assert.ok(!crosses(x.d, L.nodes[k]), "回頭的線壓到 " + k);
});

test("重點的節點、有說明文字的地方留得下字", () => {
  const PR = load();
  const g = PR.flowParse('flowchart LR\nA[一般]:::plain --> B["DRMLP"]:::key -->|一段比較長的說明| C[輸出]');
  assert.equal(!!g.nodes.A.key, false); assert.equal(g.nodes.B.key, true); assert.equal(g.nodes.B.text, "DRMLP");
  const L = PR.flowLayout(g, size), gap = (a, b) => L.nodes[b].x - L.nodes[a].x - L.nodes[a].w;
  assert.ok(gap("B", "C") > gap("A", "B") + 60, "有字的那一段比較長");
  const mid = PR.flowEdges(g, L).find((x) => x.e.label).mid; assert.ok(mid.x > L.nodes.B.x + L.nodes.B.w + 40 && mid.x < L.nodes.C.x - 40);
});

test("共同的那一層", () => {
  const PR = load();
  const g = PR.flowParse("flowchart LR\nsubgraph G1\n a --> b\nend\nsubgraph G2\n c\nend\na --> c\nx --> G1");
  assert.deepEqual({ ...PR.flowMeet(g, "a", "c") }, { level: "", a: "G1", b: "G2" });
  assert.deepEqual({ ...PR.flowMeet(g, "a", "b") }, { level: "G1", a: "a", b: "b" });
  assert.equal(PR.flowMeet(g, "a", "G1"), null);
  assert.equal(PR.flowMeet(g, "a", "a"), null);
});
test("分組和裡面的節點同名、分組包著自己：排得出來，不會繞不出去", () => {
  const PR = typeof load === "function" ? load() : global.PR, size = () => ({ w: 80, h: 40 });
  for (const src of ["flowchart LR\nsubgraph encoder[編碼器]\n  encoder[Encoder] --> pool[Pool]\nend\npool --> out[輸出]", "flowchart TD\nsubgraph a[外]\n subgraph a[內]\n  x[X] --> y[Y]\n end\nend\ny --> z[Z]",
    "flowchart TD\nsubgraph a\n b[B]\nend\nsubgraph b\n a[A]\nend\na --> b", "flowchart TD\nsubgraph s[組]\n p[P]\nend\nsubgraph s\n q[Q]\nend\np --> q"]) {
    const g = PR.flowParse(src), L = PR.flowLayout(g, size); for (const id of Object.keys(g.nodes)) assert.ok(L.nodes[id], src + " 少了 " + id); for (const x of Object.values(g.groups)) { let n = 0; for (let p = x; p.parent; p = g.groups[p.parent]) assert.ok(++n < 20, "繞不出來"); }
  }
  const g = PR.flowParse("flowchart LR\nsubgraph encoder[編碼器]\n  encoder[Encoder] --> pool[Pool]\nend"); assert.equal(g.nodes.encoder.text, "Encoder"); assert.equal(Object.values(g.groups)[0].title, "編碼器"); assert.equal(g.nodes.pool.group, g.nodes.encoder.group);
});
