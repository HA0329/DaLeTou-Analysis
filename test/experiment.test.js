/*
 * 阶段 4 策略实验引擎测试：训练段 / 保留段、多种子重复、随机基准、置信区间与校正 p。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Shared = require('../js/dlt-shared.js');
const Core = require('../js/dlt-core.js');

function buildLongRows(length) {
  const rng = Shared.mulberry32(20260829);
  const rows = [];
  const start = new Date(2020, 0, 1);
  for (let i = 0; i < length; i++) {
    const d = new Date(start.getTime() + i * 3 * 86400000);
    const iso = d.getFullYear() + '-' + Shared.pad2(d.getMonth() + 1) + '-' + Shared.pad2(d.getDate());
    const issue = String(20001 + i);
    rows.push([issue, iso,
      Shared.sampleUniform(Core.FRONT_POOL, 5, rng),
      Shared.sampleUniform(Core.BACK_POOL, 2, rng),
      100000000 + i, 200000000, []]);
  }
  return rows.reverse();
}

test('experiment：同种子可复现，训练 / 保留段、CI 与校正 p 结构完整', () => {
  const rows = buildLongRows(260);
  const options = { holdoutPeriods: 10, tuningPeriods: 20, seedCount: 2, trials: 1, minHistory: 200 };
  const a = Core.experiment(rows, options);
  const b = Core.experiment(rows, options);

  assert.deepEqual(a, b, '固定种子与分段必须给出完全一致的实验结果');
  assert.equal(a.available, true);
  assert.equal(a.methods.length, 7);
  assert.equal(a.seeds.length, 2);
  assert.equal(a.holdoutPeriods, 10);
  assert.equal(a.tuningPeriods, 20);
  assert.ok(a.baseline.netExpect < 0, '随机基准期望净回报应为负');
  assert.ok(a.splits.holdout.sample > 0, '保留段应保留完整训练历史并产出样本注数');
  assert.ok(a.splits.tuning.sample > 0, '训练段应保留完整训练历史并产出样本注数');

  a.methods.forEach((m) => {
    assert.ok(m.sample >= 0, m.name + ' 样本注数不能为负');
    assert.ok(m.winRate >= 0 && m.winRate <= 1, m.name + ' 中奖率应在 0~1');
    assert.ok(m.ci.lo <= m.winRate + 1e-9 && m.winRate <= m.ci.hi + 1e-9, m.name + ' 中奖率应落在 Wilson 区间内');
    assert.ok(m.p >= 0 && m.p <= 1, m.name + ' 原始 p 值应在 0~1');
    assert.ok(m.adjustedP >= m.p - 1e-9, m.name + ' Bonferroni 校正后 p 不应小于原始 p');
    assert.ok(['stable', 'drift', 'reversed', 'insufficient'].includes(m.stability.state), m.name + ' 稳定性状态应合法');
    assert.ok(typeof m.verdict === 'string' && m.verdict.length > 0, m.name + ' 应有结论文案');
    assert.ok(m.role && m.ablationGroup, m.name + ' 应有策略角色与消融分组');
    assert.ok(typeof m.desc === 'string', m.name + ' 应有策略说明');
  });
});

test('experiment：样本不足时返回明确原因，不产出伪报告', () => {
  const rows = buildLongRows(120);
  const r = Core.experiment(rows, { minHistory: 200 });
  assert.equal(r.available, false);
  assert.match(r.reason, /样本不足/);
  assert.equal(r.methods.length, 0);
});
