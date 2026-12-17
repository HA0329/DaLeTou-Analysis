/*
 * 双色球统计引擎单元测试
 * 合成 3 期小样本手算校验 + 规则 / 输入校验。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Shared = require('../js/ssq-shared.js');
const Core = require('../js/ssq-core.js');

const SYNTH = [
  ['00003', '2020-01-03', [1, 2, 3, 4, 5, 6], [1], 100, 1000, [['一等奖', 1, 5000000], ['六等奖', 10, 5]]],
  ['00002', '2020-01-02', [1, 2, 3, 4, 5, 7], [2], 200, 2000, []],
  ['00001', '2020-01-01', [10, 20, 30, 31, 32, 33], [16], 300, 3000, []]
];

test('双色球规则常量', () => {
  assert.equal(Shared.FRONT_MAX, 33);
  assert.equal(Shared.BACK_MAX, 16);
  assert.equal(Shared.FRONT_PICK, 6);
  assert.equal(Shared.BACK_PICK, 1);
  assert.equal(Shared.FRONT_MAX_PICK, 20);
  assert.equal(Shared.BACK_MAX_PICK, 16);
  assert.deepEqual(Shared.DRAW_WEEKDAYS, [0, 2, 4]);
  assert.equal(Shared.isDrawDay(new Date(2026, 11, 1)), true);
  assert.equal(Shared.isDrawDay(new Date(2026, 10, 30)), false);
  assert.equal(Shared.DRAW_HOUR, 21);
  assert.equal(Shared.DRAW_MINUTE, 15);
});

test('奖级映射覆盖六个奖级', () => {
  const cases = [[6, 1, 1], [6, 0, 2], [5, 1, 3], [5, 0, 4], [4, 1, 4], [4, 0, 5], [3, 1, 5], [2, 1, 6], [1, 1, 6], [0, 1, 6], [0, 0, 0]];
  for (const [f, b, lv] of cases) assert.equal(Shared.prizeLevelByHit(f, b), lv, `${f}+${b}`);
  assert.deepEqual(Shared.PRIZE_BASE, { 3: 3000, 4: 200, 5: 10, 6: 5 });
});

test('computeAll：基础计数、和值、跨度、结构', () => {
  const S = Core.computeAll(SYNTH);
  assert.equal(S.n, 3);
  assert.deepEqual(S.sums, [156, 22, 21]);
  assert.deepEqual(S.spans, [23, 6, 5]);
  assert.equal(S.sumStats.min, 21);
  assert.equal(S.sumStats.max, 156);
  assert.deepEqual(S.oddDist, { 2: 1, 3: 1, 4: 1 });
  assert.deepEqual(S.bigDist, { 0: 2, 5: 1 });
  assert.deepEqual(S.zoneTotal, [13, 1, 4]);
  assert.equal(S.frontFreq[1], 2);
  assert.equal(S.frontFreq[33], 1);
  assert.equal(S.backFreq[1], 1);
  assert.equal(S.lastDraw[0], '00003');
  assert.equal(S.firstDraw[0], '00001');
  assert.equal(S.chrono[0][0], '00001');
});

test('computeAll：重号 / 邻号 / AC / 连号', () => {
  const S = Core.computeAll(SYNTH);
  assert.deepEqual(S.repeatSeries, [null, 0, 5]);
  assert.deepEqual(S.neighborSeries, [null, 0, 1]);
  assert.deepEqual(S.acStats.hist, { 0: 1, 1: 1, 6: 1 });
  assert.equal(S.consec.hasCount, 3);
  assert.equal(S.consec.maxRun, 6);
  assert.equal(S.consec.groupDist[1], 3);
  assert.equal(S.coMatrix[1][2], 2);
  assert.equal(S.coMatrix[2][1], 2);
  let total = 0;
  for (let a = 1; a <= 33; a++) for (let b = a + 1; b <= 33; b++) total += S.coMatrix[a][b];
  assert.equal(total, 3 * 15);
});

test('computeAll：遗漏与奖金', () => {
  const S = Core.computeAll(SYNTH);
  const n1 = S.frontOmit[0];
  assert.equal(n1.num, 1);
  assert.equal(n1.count, 2);
  assert.equal(n1.curOmit, 0);
  const n33 = S.frontOmit[32];
  assert.equal(n33.count, 1);
  assert.equal(n33.curOmit, 2);
  assert.equal(S.prizeStats.jackpot.length, 1);
  assert.equal(S.prizeStats.levels['一等奖'].notes, 1);
  assert.equal(S.prizeStats.levels['六等奖'].money, 50);
});

test('sumTheoretical：精确组合数与概率归一', () => {
  const th = Core.sumTheoretical();
  assert.equal(th.total, 1107568);
  assert.equal(th.bandProbs.length, Core.SUM_BANDS.length);
  const sum = th.bandProbs.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 1) < 1e-12, '区间概率和应为 1');
});

test('predictMethod：每种方法输出 6 红 + 1 蓝且不重复', () => {
  const S = Core.computeAll(SYNTH);
  const st = Core.buildPredStats(SYNTH);
  for (const m of Object.keys(Core.PRED_METHODS).map((id) => ({ id }))) {
    const t = Core.predictMethod(m.id, st, 1, Shared.mulberry32(42))[0];
    assert.equal(t.f.length, 6, m.id + ' 红球数量');
    assert.equal(t.b.length, 1, m.id + ' 蓝球数量');
    assert.equal(new Set(t.f).size, 6, m.id + ' 红球不应重复');
    assert.ok(t.f.every((n) => n >= 1 && n <= 33));
    assert.ok(t.b[0] >= 1 && t.b[0] <= 16);
  }
});

test('parseNumsInput：合法与非法输入', () => {
  assert.deepEqual(Shared.parseNumsInput('01 02 03 04 05 06', 33, 6, 20, '红球'), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(Shared.parseNumsInput('1,2,3,4,5,6', 33, 6, 20, '红球'), [1, 2, 3, 4, 5, 6]);
  assert.throws(() => Shared.parseNumsInput('1 2 3', 33, 6, 20, '红球'), /至少/);
  assert.throws(() => Shared.parseNumsInput('1 2 3 4 5 34', 33, 6, 20, '红球'), /1–33/);
  assert.throws(() => Shared.parseNumsInput('1 2 3 4 5 5', 33, 6, 20, '红球'), /重复/);
});

test('dataFileContent：写出 detailFrom 并保留核心元信息', () => {
  const text = Shared.dataFileContent(SYNTH, {
    generatedAt: '2026-12-01T00:00:00.000Z',
    source: 'sina',
    sourceName: '新浪彩票',
    detailFrom: '00001'
  });
  const meta = Shared.parseDataMetaText(text);
  assert.equal(meta.count, 3);
  assert.equal(meta.latest, '00003');
  assert.equal(meta.detailFrom, '00001');
  assert.equal(meta.sourceName, '新浪彩票');
  assert.equal(Shared.parseDataFileText(text).length, 3);
});
