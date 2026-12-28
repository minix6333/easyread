// 「@」後面打日期：今天、週五、下週三、12/31…  node --test tests/test_mention_day.cjs
"use strict";
const test = require("node:test"), assert = require("node:assert"), path = require("node:path");
globalThis.window = { PR: { t: (s) => s } };
require(path.join(__dirname, "../easyread/web/js/common/mention.js"));
const D = (q) => globalThis.window.PR.parseDay(q, new Date(2026, 11, 29, 15).getTime());  // 2026-12-29 是星期二
test("今天、明天、幾天後", () => { assert.equal(D("今天"), "2026-12-29"); assert.equal(D("明天"), "2026-12-30"); assert.equal(D("3天後"), "2027-01-01"); assert.equal(D("2週後"), "2027-01-12"); assert.equal(D("tomorrow"), "2026-12-30"); });
test("週幾：下一個；同一天算下一週；下週三是下個星期的", () => { assert.equal(D("週五"), "2027-01-01"); assert.equal(D("週二"), "2027-01-05"); assert.equal(D("下週三"), "2027-01-06"); assert.equal(D("下週一"), "2027-01-04"); assert.equal(D("禮拜天"), "2027-01-03"); });
test("月日：沒寫年份而且過很久了就是明年；亂打的不算", () => { assert.equal(D("12/31"), "2026-12-31"); assert.equal(D("1/5"), "2027-01-05"); assert.equal(D("2028-02-03"), "2028-02-03"); assert.equal(D("13/40"), ""); assert.equal(D("karan"), ""); });
