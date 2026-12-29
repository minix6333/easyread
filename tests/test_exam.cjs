// 考卷（js/common/exam.js）：按鍵怎麼變成作答。  node --test tests/test_exam.cjs
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const PR = {}; vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../easyread/web/js/common/exam.js"), "utf8"), { window: { PR }, document: {} });
const J = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
test("單選：數字和字母都行，超出選項的不算", () => { const q = { k: "choice", opts: ["a", "b", "c", "d"] }; assert.equal(PR.examKey(q, undefined, "2"), 1); assert.equal(PR.examKey(q, 0, "D"), 3); assert.equal(PR.examKey(q, 0, "5"), undefined); assert.equal(PR.examKey(q, 0, "Tab"), undefined); });
test("多選：再按一次拿掉，照順序排", () => { const q = { k: "multi", opts: ["a", "b", "c"] }; assert.deepEqual(J(PR.examKey(q, [2], "a")), [0, 2]); assert.deepEqual(J(PR.examKey(q, [0, 2], "3")), [0]); assert.deepEqual(J(PR.examKey(q, undefined, "2")), [1]); });
test("是非：O X、1 2、T F", () => { for (const [k, v] of [["o", true], ["X", false], ["1", true], ["2", false], ["f", false]]) assert.equal(PR.examKey({ k: "tf" }, undefined, k), v); assert.equal(PR.examKey({ k: "tf" }, undefined, "9"), undefined); });
test("簡答：字就是字，不當成選項", () => assert.equal(PR.examKey({ k: "short" }, "", "a"), undefined));
