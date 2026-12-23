/*
 * v3.2.0 新功能测试：
 *  - gammln / chiSquareP 修复后的精度
 *  - chunkAudit / payoutDistribution / monteCarlo / sha256Hex 纯函数
 *  - nearestMiss「差一点」最近未中奖枚举
 *  - 页面集成：随机性实验室、频率早期提示、剔除早期范围档、期望账、数据指纹、数据诊所联动
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { createSandbox } = require('./helpers/mock-dom.js');
const Shared = require('../js/dlt-shared.js');
const SsqShared = require('../js/ssq-shared.js');
const Core = require('../js/dlt-core.js');
const SsqCore = require('../js/ssq-core.js');
const GameCheck = require('../js/game-check.js');

const ROOT = path.join(__dirname, '..');
const rawData = Shared.parseDataFileText(fs.readFileSync(path.join(ROOT, 'data.js'), 'utf8'));
const ssqRawData = SsqShared.parseDataFileText(fs.readFileSync(path.join(ROOT, 'ssq-data.js'), 'utf8'));

// ---------- 纯函数 ----------

test('chiSquareP：修复 gammln 后与参考值一致', () => {
  const near = (got, want, eps) => assert.ok(Math.abs(got - want) < eps, `期望 ${want}，实际 ${got}`);
  near(Core.chiSquareP(32.79, 34), 0.5268, 1e-3);
  near(Core.chiSquareP(25.16, 34), 0.8642, 1e-3);
  near(Core.chiSquareP(3.841, 1), 0.05001, 1e-4);
  assert.ok(Core.chiSquareP(87.84, 34) > 1e-6 && Core.chiSquareP(87.84, 34) < 1.3e-6);
  assert.ok(Core.chiSquareP(127.55, 34) < 1e-10);
  assert.ok(Core.chiSquareP(138.52, 34) < 1e-12);
  assert.equal(Core.chiSquareP(0, 5), 1, 'χ²=0 时 p 应为 1');
  assert.ok(Core.chiSquareP(200, 1) < 1e-30, '极大 χ² 的 p 应趋近 0');
  // p 值必须在 [0,1] 且随 χ² 单调不增
  const a = Core.chiSquareP(20, 10), b = Core.chiSquareP(30, 10);
  assert.ok(a >= 0 && a <= 1 && a > b, 'p 值应在 [0,1] 且随统计量增大而下降');
});

test('chunkAudit：合成偏差数据必检出，真实数据最早两块显著异常', () => {
  // 合成：每期前区固定 01–05，统计量极大 → 必为 bad
  const bad = [];
  for (let i = 0; i < 500; i++) {
    bad.push(['90000' + i, '2020-' + Shared.pad2((i % 12) + 1) + '-' + Shared.pad2((i % 28) + 1), [1, 2, 3, 4, 5], [1, 2], 0, 0, []]);
  }
  const sb = Core.chunkAudit(bad, { size: 500 });
  assert.equal(sb.length, 1);
  assert.equal(sb[0].n, 500);
  assert.equal(sb[0].flag, 'bad');
  assert.ok(sb[0].front.statistic > 500, '完全集中分布 χ² 应极大');
  assert.ok(sb[0].front.pValue < 1e-6);

  // 真实数据（rows 新→旧）：输出应 旧→新，最早两块坏，其余正常；期数总和 = 总期数
  const blocks = Core.chunkAudit(rawData, { size: 500 });
  assert.ok(blocks.length >= 6, '至少 6 个 500 期区块');
  assert.equal(blocks[0].from, '07001');
  assert.equal(blocks[0].to, '10100');
  assert.equal(blocks[1].from, '10101');
  assert.equal(blocks[1].to, '13139');
  assert.equal(blocks[0].flag, 'bad');
  assert.equal(blocks[1].flag, 'bad');
  assert.equal(blocks[blocks.length - 1].flag, 'ok');
  assert.equal(blocks.reduce((s, b) => s + b.n, 0), rawData.length);
  assert.ok(blocks[0].fromDate < blocks[blocks.length - 1].toDate, '区块按时间从旧到新');
  // 后区在这些早期区块里并未显著异常（问题只在前区）
  assert.ok(blocks[0].back.pValue > 0.05);
});

test('payoutDistribution：概率归一、精确枚举固定奖期望', () => {
  const d = Core.payoutDistribution({});
  const sum = d.outcomes.reduce((s, o) => s + o.p, 0);
  assert.ok(Math.abs(sum - 1) < 1e-12, '概率之和应为 1');
  assert.ok(Math.abs(d.pAnyFixed - 0.0667038) < 1e-5, '每期至少中一注固定奖约 6.67%');
  assert.ok(Math.abs(d.expectedFixed - 0.55496) < 1e-3, '单注固定奖期望约 0.555 元');
  assert.ok(Math.abs(d.pFloat - 9.8e-7) < 1e-8, '浮动奖（一、二等奖）概率约 1/102 万');
  const zero = d.outcomes.find((o) => o.pay === 0);
  assert.ok(zero && zero.p > 0.93 && zero.p < 0.94, '不中任何奖概率约 93.3%');
  assert.ok(d.outcomes.some((o) => o.pay === 5), '应包含 5 元末等奖');
  // 升级档 / 福运奖枚举不应抛错且概率仍归一
  [{ upgraded: true }, { fuyun: true }, { upgraded: true, fuyun: true }].forEach((o) => {
    const x = Core.payoutDistribution(o);
    const s = x.outcomes.reduce((a, b) => a + b.p, 0);
    assert.ok(Math.abs(s - 1) < 1e-12);
  });
});

test('monteCarlo：同种子可复现，成本 / 净收益 / 直方图自洽', () => {
  const a = Core.monteCarlo({ periods: 104, runs: 200, seed: 42 });
  const b = Core.monteCarlo({ periods: 104, runs: 200, seed: 42 });
  assert.deepEqual(a, b, '同种子结果应完全一致');
  assert.equal(a.periods, 104);
  assert.equal(a.runs, 200);
  assert.equal(a.cost, 104 * 2, '成本 = 期数 × 每注价格');
  assert.ok(Math.abs(a.meanNet - (a.meanPay - a.cost)) < 1e-9, 'meanNet = meanPay - cost');
  assert.ok(a.meanNet < 0, '长期期望应为负');
  assert.ok(a.pProfit >= 0 && a.pProfit <= 1);
  assert.equal(a.hist.counts.reduce((x, y) => x + y, 0), a.runs, '直方图计数总和 = 模拟次数');
  assert.ok(a.hist.lo <= a.hist.hi && a.p5 <= a.p95);
  // 期数越长期望亏得越多
  const long = Core.monteCarlo({ periods: 520, runs: 200, seed: 42 });
  assert.ok(long.meanNet < a.meanNet);
});

test('sha256Hex：与 Node crypto 结果一致', () => {
  ['', 'abc', 'hello world', '中文测试🎲', 'a'.repeat(1000)].forEach((s) => {
    const want = crypto.createHash('sha256').update(s, 'utf8').digest('hex');
    assert.equal(Shared.sha256Hex(s), want, '输入：' + s.slice(0, 20));
  });
  assert.equal(typeof SsqShared.sha256Hex, 'function', '双色球 Shared 也应带 sha256Hex');
});

test('nearestMiss：大乐透 / 双色球未中奖时给出「差一点」最小补号', () => {
  const D = GameCheck.create(Shared);
  const S = GameCheck.create(SsqShared);

  const d20 = D.nearestMiss(2, 0, false);
  assert.equal(d20.need, 1, '2+0 只差 1 个号');
  assert.equal(d20.options.length, 2);
  assert.ok(d20.options.some((o) => o.addF === 0 && o.addB === 1 && o.f === 2 && o.b === 1 && o.level === 7 && o.fixed === 5), '补 1 后区 → 2+1 七等奖 5 元');
  assert.ok(d20.options.some((o) => o.addF === 1 && o.addB === 0 && o.f === 3 && o.b === 0 && o.level === 7 && o.fixed === 5), '补 1 前区 → 3+0 七等奖 5 元');

  const d01 = D.nearestMiss(0, 1, false);
  assert.equal(d01.need, 1);
  assert.deepEqual(d01.options.map((o) => [o.addF, o.addB, o.f, o.b]), [[0, 1, 0, 2]]);

  const d10 = D.nearestMiss(1, 0, false);
  assert.equal(d10.need, 2, '1+0 需补 2 个号');
  assert.equal(d10.options.length, 3);

  const d30 = D.nearestMiss(3, 0, false);
  assert.equal(d30.need, 1);
  assert.ok(d30.options.some((o) => o.f === 4 && o.b === 0 && o.level === 5 && o.fixed === 150), '补 1 前区 → 4+0 五等奖 150 元');
  assert.ok(d30.options.some((o) => o.f === 3 && o.b === 1 && o.level === 6 && o.fixed === 15), '补 1 后区 → 3+1 六等奖 15 元');

  // 满额号码无法再补（5+2 没有任何可补的号）
  assert.equal(D.nearestMiss(5, 2, false), null);
  // 4+2 的情况：只从「继续补号可到的最高奖级」角度给出一等奖补法（页面只在未中奖时才调用）
  const d42 = D.nearestMiss(4, 2, false);
  assert.equal(d42.need, 1);
  assert.equal(d42.options[0].level, 1);

  const s30 = S.nearestMiss(3, 0, false);
  assert.equal(s30.need, 1);
  assert.deepEqual(s30.options.map((o) => [o.f, o.b, o.level, o.fixed]).sort(), [[3, 1, 5, 10], [4, 0, 5, 10]].sort());
  const s20 = S.nearestMiss(2, 0, false);
  assert.deepEqual(s20.options.map((o) => [o.f, o.b, o.level, o.fixed]), [[2, 1, 6, 5]]);
  const s00 = S.nearestMiss(0, 0, false);
  assert.equal(s00.need, 1, '双色球只要补 1 个蓝球就能中六等奖');
  assert.equal(S.nearestMiss(6, 1, false), null);
});

// ---------- 页面集成 ----------

const DLT_SCRIPTS = [
  'js/game-rules.js', 'js/game-shared.js', 'js/dlt-shared.js', 'js/dlt-sources.js', 'js/game-core.js', 'js/dlt-core.js',
  'js/dlt-charts.js', 'js/feature-registry.js', 'js/plugin-host.js', 'js/builtin-plugins.js',
  'js/plugins/overview-workbench.js', 'js/plugins/frequency-analysis.js', 'js/plugins/visualization-core.js',
  'js/plugins/prize-tools.js', 'js/plugins/experiment-lab.js', 'js/plugins/history-records.js',
  'js/plugins/pick-lab-tool.js', 'js/plugins/number-check.js', 'js/plugins/randomness-lab.js',
  'js/game-check.js', 'js/dlt-check.js', 'js/game-share.js', 'js/dlt-share.js', 'js/game-app.js', 'js/dlt-app.js'
];
const SSQ_SCRIPTS = [
  'js/game-rules.js', 'js/game-shared.js', 'js/ssq-shared.js', 'js/ssq-sources.js', 'js/game-core.js', 'js/ssq-core.js',
  'js/dlt-charts.js', 'js/feature-registry.js', 'js/plugin-host.js', 'js/builtin-plugins.js',
  'js/plugins/overview-workbench.js', 'js/plugins/frequency-analysis.js', 'js/plugins/visualization-core.js',
  'js/plugins/prize-tools.js', 'js/plugins/experiment-lab.js', 'js/plugins/history-records.js',
  'js/plugins/pick-lab-tool.js', 'js/plugins/number-check.js', 'js/plugins/randomness-lab.js',
  'js/game-check.js', 'js/ssq-check.js', 'js/game-share.js', 'js/ssq-share.js', 'js/game-app.js', 'js/ssq-app.js'
];

function bootDlt(opts) {
  const env = createSandbox(Object.assign({ rawData }, opts || {}));
  vm.createContext(env.sandbox);
  DLT_SCRIPTS.forEach((f) => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), env.sandbox, { filename: f }));
  return env;
}
function bootSsq(opts) {
  const env = createSandbox(Object.assign({ ssqRawData }, opts || {}));
  vm.createContext(env.sandbox);
  SSQ_SCRIPTS.forEach((f) => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), env.sandbox, { filename: f }));
  return env;
}
function text(el) { return (el && el.innerHTML) || ''; }

test('大乐透 v3.2.0 初始化：随机性实验室、早期提示、期望账、数据指纹', () => {
  const env = bootDlt();
  const g = env.getEl;

  // 页脚数据指纹（16 位十六进制）
  assert.match(text(g('dataFingerprint')), /^数据指纹 SHA-256 [0-9a-f]{16}$/);
  assert.equal(text(g('dataFingerprint')), '数据指纹 SHA-256 ' + Shared.sha256Hex(JSON.stringify(rawData)).slice(0, 16));

  // 随机性实验室：默认在长期模拟页签
  assert.equal(g('labSim').hidden, false);
  assert.equal(g('labAudit').hidden, true);
  assert.equal(g('labTabSim').classList.contains('active'), true);
  assert.match(text(g('labSimIntro')), /每期只买/);
  assert.match(text(g('labSimStats')), /总投入/);
  assert.match(text(g('labSimStats')), /3,120 元/, '默认 1560 期 × 2 元');
  assert.match(text(g('labSimStats')), /回本概率/);
  assert.match(text(g('labSimStats')), /中位净收益/);
  assert.match(text(g('labPeriodsLabel')), /连买 1,560 期 ≈ 10\.0 年/);
  assert.match(text(g('labSimNote')), /固定奖期望仅 0\.55 元/);
  assert.match(text(g('labSimNote')), /未计入/);

  // 数据体检页签内容（藏起来也已渲染）
  assert.match(text(g('labAuditSummary')), /分段卡方体检/);
  assert.match(text(g('labAuditSummary')), new RegExp(Math.ceil(rawData.length / 500) + ' 块'));
  assert.match(text(g('labAuditSummary')), /2 块/);
  assert.match(text(g('labAuditSummary')), /labUseClean/, '有异常区块时应提供一键切到干净范围');
  assert.match(text(g('labAuditTable')), /07001–10100/);
  assert.match(text(g('labAuditTable')), /rlab-row-bad/);
  assert.match(text(g('labAuditTable')), /显著异常/);
  assert.match(text(g('labHotIllusion')), /热号错觉/);
  assert.match(text(g('labHotIllusion')), /2013-11-27 之后/);

  // 频率面板早期提示
  assert.equal(g('freqEarlyNote').hidden, false);
  assert.match(text(g('freqEarlyNote')), /早期数据提醒/);
  assert.match(text(g('freqEarlyNote')), /07001–10100、10101–13139/);
  assert.match(text(g('freqEarlyNote')), /freqUseClean/);
  assert.match(text(g('freqEarlyNote')), /freqGoLab/);

  // 规则页期望账
  assert.match(text(g('rulesExpect')), /总投入/);
  assert.match(text(g('rulesExpect')), /2,400 元/, '默认每月 20 元 × 10 年');
  assert.match(text(g('rulesExpect')), /期望净亏/);
  assert.match(text(g('rulesExpect')), /包圆全部组合要多少钱/);
  assert.match(text(g('rulesExpect')), /21,425,712 注/);
  assert.match(text(g('rulesExpect')), /头奖有多难/);
  assert.match(text(g('rulesExpect')), /不构成任何投注建议/);
  assert.match(g('expNote').textContent, /加权返奖率/);

  // 插件中心
  assert.match(text(g('pluginRegistry')), /data-plugin-card="randomness-lab"/);
  assert.match(text(g('pluginRegistry')), /随机性实验室/);
  assert.match(text(g('pluginRegistry')), /9 \/ 9 个运行中/);

  // 范围下拉新增剔除早期档
  assert.match(fs.readFileSync(path.join(ROOT, '大乐透历史数据分析.html'), 'utf8'),
    /<option value="after:2013-11-27">2013-11-27 之后（剔除早期异常数据）<\/option>/);
  assert.doesNotMatch(fs.readFileSync(path.join(ROOT, '双色球历史数据分析.html'), 'utf8'), /after:2013/);
});

test('大乐透随机性实验室：切页签、快捷期数、滑杆重算', () => {
  const env = bootDlt();
  const g = env.getEl;

  g('labTabAudit').fire('click');
  assert.equal(g('labAudit').hidden, false);
  assert.equal(g('labSim').hidden, true);
  assert.equal(g('labTabAudit').classList.contains('active'), true);
  assert.equal(g('labTabSim').classList.contains('active'), false);

  g('labTabSim').fire('click');
  assert.equal(g('labSim').hidden, false);
  assert.equal(g('labAudit').hidden, true);

  g('labQuick1').fire('click');
  assert.match(text(g('labSimStats')), /312 元/, '1 年 = 156 期 × 2 元');
  assert.match(text(g('labSimStats')), /156 期 × 2 元/);
  assert.equal(g('labPeriods').value, '156');
  assert.match(g('labPeriodsLabel').textContent, /连买 156 期/);

  g('labQuick3').fire('click');
  assert.match(text(g('labSimStats')), /936 元/, '3 年 = 468 期 × 2 元');
  assert.equal(g('labPeriods').value, '468');

  g('labQuick10').fire('click');
  assert.match(text(g('labSimStats')), /3,120 元/);

  g('labPeriods').value = '520';
  g('labPeriods').fire('input');
  assert.match(g('labPeriodsLabel').textContent, /连买 520 期 ≈ 3\.3 年/);
  g('labPeriods').fire('change');
  assert.match(text(g('labSimStats')), /1,040 元/, '520 期 × 2 元');
  assert.match(text(g('labSimStats')), /520 期 × 2 元/);
});

test('大乐透：剔除早期范围一键切换（频率提示 / 实验室 / 数据诊所三处入口一致）', () => {
  const storage = {};
  const env = bootDlt({ storage });
  const g = env.getEl;

  // 入口 1：频率面板提示条按钮
  g('freqEarlyNote').fire('click', { target: { id: 'freqUseClean' } });
  assert.equal(g('globalRange').value, 'after:2013-11-27');
  assert.match(text(g('overview')), /2013-11-27 之后/);
  const cleanN = rawData.filter((r) => String(r[1]) > '2013-11-27').length;
  assert.match(text(g('overview')), new RegExp(cleanN + ' 期'));
  assert.equal(g('freqEarlyNote').hidden, true, '切到干净范围后提示条应隐藏');
  assert.match(text(g('freqTest')), /χ²=32\.\d+，df=34/, '剔除后前区 χ² 应约 32.8（随新数据小幅变动）');
  assert.match(text(g('freqTest')), /p=0\.5\d*/, 'p 值应约 0.52（验证 gammln 修复后 p 值合理）');
  assert.match(text(g('freqTest')), /未见明显偏离/);
  assert.deepEqual(JSON.parse(storage['dlt_range_v1']), 'after:2013-11-27');

  // 刷新后保持
  const env2 = bootDlt({ storage });
  assert.equal(env2.getEl('globalRange').value, 'after:2013-11-27');
  assert.equal(env2.getEl('freqEarlyNote').hidden, true);

  // 切回全部 → 提示条又出现
  env2.getEl('globalRange').fire('change', { target: { value: '0' } });
  assert.equal(env2.getEl('freqEarlyNote').hidden, false);
  assert.match(text(env2.getEl('freqTest')), /与均匀随机模型存在统计偏离/, '全部历史前区仍显著偏离');
  assert.match(text(env2.getEl('freqTest')), /p=&lt;0\.0001|p=<0\.0001/);

  // 入口 2：随机性实验室的数据体检按钮
  env2.getEl('randomlab').fire('click', { target: { id: 'labUseClean' } });
  assert.equal(env2.getEl('globalRange').value, 'after:2013-11-27');
  assert.equal(env2.getEl('freqEarlyNote').hidden, true);
  assert.doesNotMatch(text(env2.getEl('labAuditSummary')), /labUseClean/, '已处于剔除早期范围时不再显示切换按钮');
  assert.match(text(env2.getEl('labAuditSummary')), /当前统计范围已是 2013-11-27 之后/);

  // 入口 3：频率提示条的「查看数据体检」只跳转（在 mock 中不抛错即可）
  env2.getEl('globalRange').value = '0';
  env2.getEl('globalRange').fire('change', { target: { value: '0' } });
  assert.equal(env2.getEl('freqEarlyNote').hidden, false, '切回全部后提示条应重新出现');
  env2.getEl('freqEarlyNote').fire('click', { target: { id: 'freqGoLab' } });
  assert.equal(env2.getEl('globalRange').value, '0', '查看数据体检不应改统计范围');
  assert.match(text(env2.getEl('overview')), /全部 \d+ 期/);
});

test('大乐透：规则页期望账随月投入 / 年数重算', () => {
  const env = bootDlt();
  const g = env.getEl;
  g('expMonthly').value = '100';
  g('expMonthly').fire('change', { target: { value: '100' } });
  assert.match(text(g('rulesExpect')), /12,000 元/, '每月 100 元 × 10 年');
  assert.match(text(g('rulesExpect')), /每月 100 元 × 10 年/);

  g('expYears').value = '20';
  g('expYears').fire('change', { target: { value: '20' } });
  assert.match(text(g('rulesExpect')), /24,000 元/);
  assert.match(text(g('rulesExpect')), /每月 100 元 × 20 年 = 12,000 注/);
  assert.match(text(g('rulesExpect')), /期望拿回/);
  assert.match(text(g('rulesExpect')), /期望净亏/);
});

test('大乐透数据诊所：历史均匀性摘要与跳转数据体检', () => {
  const env = bootDlt();
  const g = env.getEl;
  g('btnDataHealth').fire('click');
  assert.equal(g('dataModal').hidden, false, '数据诊所弹窗应打开');
  const dm = text(g('dmQuality'));
  assert.match(dm, /历史均匀性/);
  assert.match(dm, /发现 2 个显著异常区块/);
  assert.match(dm, /07001–10100、10101–13139/);
  assert.match(dm, /dmGoLab/);

  g('dmQuality').fire('click', { target: { id: 'dmGoLab' } });
  assert.equal(g('dataModal').hidden, true, '点跳转应关闭弹窗');
  assert.equal(g('labTabAudit').classList.contains('active'), true, '应切到数据体检页签');
  assert.equal(g('labAudit').hidden, false);
  assert.equal(g('labSim').hidden, true);
});

test('大乐透中奖查询：未中奖时显示「差一点」并列出最小补号', () => {
  const env = bootDlt();
  const g = env.getEl;
  const latest = rawData[0];
  const f2 = [latest[2][0], latest[2][1]];
  const extra = [];
  for (let n = 1; n <= 35 && extra.length < 3; n++) if (!latest[2].includes(n) && !f2.includes(n)) extra.push(n);
  const b2 = [];
  for (let n = 1; n <= 12 && b2.length < 2; n++) if (!latest[3].includes(n)) b2.push(n);
  g('ckFront').value = f2.concat(extra).map(Shared.pad2).join(' ');
  g('ckBack').value = b2.map(Shared.pad2).join(' ');
  g('ckTerm').value = latest[0];
  g('btnCheck').fire('click');
  const out = text(g('ckResult'));
  assert.match(out, /未中奖/, '2+0 应判定未中奖');
  assert.match(out, /ck-near/, '应出现「差一点」提示块');
  assert.match(out, /只差 1 个号/);
  assert.match(out, /2\+1 七等奖（5 元）/, '补 1 个后区 → 2+1 七等奖');
  assert.match(out, /3\+0 七等奖（5 元）/, '补 1 个前区 → 3+0 七等奖');
});

test('双色球 v3.2.0：实验室体检无异常、无早期提示、期望账与指纹可用', () => {
  const env = bootSsq();
  const g = env.getEl;

  assert.match(text(g('dataFingerprint')), /^数据指纹 SHA-256 [0-9a-f]{16}$/);
  assert.equal(g('freqEarlyNote').hidden, true, '双色球没有显著异常区块，不应出现早期提示');
  assert.equal(text(g('freqEarlyNote')), '');

  assert.match(text(g('labSimStats')), /总投入/);
  assert.match(text(g('labSimStats')), /3,120 元/);
  assert.match(text(g('labSimNote')), /固定奖期望仅 0\.49 元/);
  assert.match(text(g('labSimNote')), /未计入/);

  assert.match(text(g('labAuditSummary')), /8 块/);
  assert.match(text(g('labAuditSummary')), /未发现显著异常/);
  assert.doesNotMatch(text(g('labAuditSummary')), /labUseClean/, '双色球无异常，不应出现剔除按钮');
  assert.match(text(g('labHotIllusion')), /换个窗口/);
  assert.doesNotMatch(text(g('labHotIllusion')), /2013-11-27/);

  assert.match(text(g('rulesExpect')), /红球 C\(33,6\)/);
  assert.match(text(g('rulesExpect')), /17,721,088 注/, '双色球总组合数 1772 万注');
  assert.match(text(g('rulesExpect')), /期望净亏/);
  assert.match(text(g('rulesExpect')), /不构成任何投注建议/);

  g('labTabAudit').fire('click');
  assert.equal(g('labAudit').hidden, false);
  assert.equal(g('labSim').hidden, true);
  assert.match(text(g('labAuditTable')), /2003001–2006136/, '最早区块 2003001 起');
  assert.doesNotMatch(text(g('labAuditTable')), /rlab-row-bad/, '双色球无显著异常区块，不应有坏行样式');
  assert.match(text(g('labAuditTable')), /p&lt;0\.05/, '个别 p<0.05 区块按 warn 正常展示');
});

test('双色球中奖查询：未中奖也显示「差一点」', () => {
  const env = bootSsq();
  const g = env.getEl;
  const latest = ssqRawData[0];
  const f2 = [latest[2][0], latest[2][1]];
  const extra = [];
  for (let n = 1; n <= 33 && extra.length < 4; n++) if (!latest[2].includes(n) && !f2.includes(n)) extra.push(n);
  let b = 1;
  if (latest[3].includes(b)) b = 2;
  g('ckFront').value = f2.concat(extra).map(Shared.pad2).join(' ');
  g('ckBack').value = Shared.pad2(b);
  g('ckTerm').value = latest[0];
  g('btnCheck').fire('click');
  const out = text(g('ckResult'));
  assert.match(out, /未中奖/);
  assert.match(out, /ck-near/);
  assert.match(out, /只差 1 个号/);
  assert.match(out, /六等奖（5 元）/, '补 1 个蓝球 → 六等奖 5 元');
});