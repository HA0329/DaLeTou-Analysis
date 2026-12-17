/*
 * 双色球中奖查询：福运奖（特别规定期间）单元测试。
 * 福运奖是否启用以当期开奖公告是否列出「福运奖」为准。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Shared = require('../js/ssq-shared.js');
global.SsqShared = Shared;
require('../js/ssq-check.js');
const Check = global.SsqCheck;

const FD = [1, 2, 3, 4, 5, 6];
const BD = [7];

test('福运奖：3+0 在特别规定期按 5 元计，不在期不计', () => {
  const F = [1, 2, 3, 10, 11, 12];
  const B = [8];
  const off = Check.countByLevel(F, B, FD, BD, false);
  assert.equal(Object.keys(off.stat).length, 0);

  const on = Check.countByLevel(F, B, FD, BD, true);
  assert.equal(on.stat[7].combos, 1);
  assert.equal(on.stat[7].money, 5);
  assert.equal(Shared.FUYUN.name, '福运奖');
  assert.equal(Shared.FUYUN.base, 5);
});

test('福运奖与常规奖级并存：4+0 按五等奖，3+0 另计福运奖', () => {
  const F = [1, 2, 3, 4, 10, 11, 12, 13];
  const B = [8];
  const res = Check.countByLevel(F, B, FD, BD, true);
  assert.equal(res.stat[5].combos, 6);
  assert.equal(res.stat[5].money, 60);
  assert.equal(res.stat[7].combos, 16);
  assert.equal(res.stat[7].money, 80);
});
