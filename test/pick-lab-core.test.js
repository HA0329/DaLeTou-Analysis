/*
 * 选号玩法实验室：纯计算核心 + 两页契约测试。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Core = require('../js/pick-lab-core.js');

const ROOT = path.join(__dirname, '..');
const DLT_CFG = {
  front: { label: '前区', max: 35, need: 5, bigThreshold: 18 },
  back: { label: '后区', max: 12, need: 2, bigThreshold: 6 },
  price: 2,
  maxTickets: 500
};
const SSQ_CFG = {
  front: { label: '红球', max: 33, need: 6, bigThreshold: 17 },
  back: { label: '蓝球', max: 16, need: 1, bigThreshold: 9 },
  price: 2,
  maxTickets: 500
};

test('组合数与阶乘边界', () => {
  assert.equal(Core.comb(5, 3), 10);
  assert.equal(Core.comb(5, 0), 1);
  assert.equal(Core.comb(5, 5), 1);
  assert.equal(Core.comb(3, 5), 0);
  assert.deepEqual(Core.combinations([1, 2, 3], 2), [[1, 2], [1, 3], [2, 3]]);
});

test('大乐透胆拖校验与组合数', () => {
  const sel = {
    front: { lucky: [3, 18], drag: [5, 9, 22, 27, 31] },
    back: { lucky: [7], drag: [2, 11] }
  };
  const v = Core.validate(sel, DLT_CFG);
  assert.equal(v.ok, true);
  assert.equal(v.front.fillNeed, 3);
  assert.equal(v.front.combinations, 10);
  assert.equal(v.back.fillNeed, 1);
  assert.equal(v.back.combinations, 2);
  assert.equal(v.totalCombinations, 20);
  const s = Core.summary(sel, DLT_CFG, 'full');
  assert.equal(s.estimated, 20);
  assert.equal(s.cost, 40);
});

test('胆码与拖码重复 / 越界 / 不足时拒绝', () => {
  const dup = {
    front: { lucky: [1, 1], drag: [2, 3, 4] },
    back: { lucky: [1], drag: [2] }
  };
  assert.equal(Core.validate(dup, DLT_CFG).ok, false);

  const overlap = {
    front: { lucky: [1, 2, 3], drag: [3, 4, 5] },
    back: { lucky: [1], drag: [2] }
  };
  assert.equal(Core.validate(overlap, DLT_CFG).ok, false);

  const out = {
    front: { lucky: [1, 2], drag: [3, 4, 36] },
    back: { lucky: [1], drag: [2] }
  };
  assert.equal(Core.validate(out, DLT_CFG).ok, false);

  const short = {
    front: { lucky: [1, 2], drag: [3, 4] },
    back: { lucky: [1], drag: [2] }
  };
  assert.equal(Core.validate(short, DLT_CFG).ok, false);
});

test('全组合展开：每注含幸运号、无重复、按序', () => {
  const sel = {
    front: { lucky: [3, 18], drag: [5, 9, 22, 27, 31] },
    back: { lucky: [7], drag: [2, 11] }
  };
  const res = Core.expand(sel, DLT_CFG);
  assert.equal(res.ok, true);
  assert.equal(res.tickets.length, 20);
  const seen = new Set();
  res.tickets.forEach((t) => {
    assert.equal(t.f.length, 5);
    assert.equal(t.b.length, 2);
    assert.ok(t.f.includes(3) && t.f.includes(18));
    assert.ok(t.b.includes(7));
    assert.deepEqual(t.f, t.f.slice().sort((a, b) => a - b));
    assert.deepEqual(t.b, t.b.slice().sort((a, b) => a - b));
    const key = t.f.join(',') + '|' + t.b.join(',');
    assert.ok(!seen.has(key), '出现重复组合：' + key);
    seen.add(key);
  });
});

test('旧接口：单注与抽 N 注去重且全部含胆码', () => {
  const sel = {
    front: { lucky: [3, 18], drag: [5, 9, 22, 27, 31] },
    back: { lucky: [7], drag: [2, 11] }
  };
  const one = Core.generate(sel, DLT_CFG, 'single', { strategy: 'random' });
  assert.equal(one.ok, true);
  assert.equal(one.tickets.length, 1);
  assert.ok(one.tickets[0].f.includes(3) && one.tickets[0].f.includes(18));
  assert.ok(one.tickets[0].b.includes(7));

  const stats = {
    frontFreq: { 3: 100, 18: 90, 5: 30, 9: 20, 22: 10, 27: 8, 31: 5 },
    backFreq: { 7: 50, 2: 20, 11: 10 },
    frontOmit: { 5: 10, 9: 2, 22: 1, 27: 0, 31: 4 },
    backOmit: { 2: 2, 11: 1 },
    frontAvgSum: 90
  };
  const sample = Core.generate(sel, DLT_CFG, 'sample', { count: 5, strategy: 'hot', stats });
  assert.equal(sample.ok, true);
  assert.equal(sample.tickets.length, 5);
  const seen = new Set();
  sample.tickets.forEach((t) => {
    assert.ok(t.f.includes(3) && t.f.includes(18));
    assert.ok(t.b.includes(7));
    const key = t.f.join(',') + '|' + t.b.join(',');
    assert.ok(!seen.has(key));
    seen.add(key);
  });
});

test('旧接口：全组合超上限时拒绝，抽 N 注自动截断', () => {
  const sel = {
    front: { lucky: [1], drag: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21] },
    back: { lucky: [1], drag: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11] }
  };
  const v = Core.validate(sel, DLT_CFG);
  assert.equal(v.ok, true);
  assert.ok(v.totalCombinations > DLT_CFG.maxTickets);
  assert.equal(Core.expand(sel, DLT_CFG).ok, false);
  const s = Core.summary(sel, DLT_CFG, 'full');
  assert.equal(s.tooMany, true);
  const sample = Core.generate(sel, DLT_CFG, 'sample', { count: 5, strategy: 'random' });
  assert.equal(sample.ok, true);
  assert.ok(sample.tickets.length <= 5);
});

test('双色球同构：锁蓝球 + 红球胆拖', () => {
  const sel = {
    front: { lucky: [1, 2, 3], drag: [4, 5, 6, 7, 8] },
    back: { lucky: [9], drag: [] }
  };
  const v = Core.validate(sel, SSQ_CFG);
  assert.equal(v.ok, true);
  assert.equal(v.front.fillNeed, 3);
  assert.equal(v.front.combinations, 10);
  assert.equal(v.back.combinations, 1);
  const res = Core.expand(sel, SSQ_CFG);
  assert.equal(res.tickets.length, 10);
  res.tickets.forEach((t) => {
    assert.equal(t.f.length, 6);
    assert.equal(t.b.length, 1);
    assert.ok(t.f.includes(1) && t.f.includes(2) && t.f.includes(3));
    assert.equal(t.b[0], 9);
  });
});

test('普通复式：前区 8 个 + 后区 4 个 = 336 注', () => {
  const sel = {
    front: { lucky: [], drag: [1, 2, 3, 4, 5, 6, 7, 8] },
    back: { lucky: [], drag: [1, 2, 3, 4] }
  };
  const info = Core.compoundInfo(sel, DLT_CFG);
  assert.equal(info.valid, true);
  assert.equal(info.totalCombinations, 336);
  assert.equal(info.cost, 672);
  const res = Core.generate(sel, DLT_CFG, 'compound');
  assert.equal(res.ok, true);
  assert.equal(res.tickets.length, 336);
  const seen = new Set();
  res.tickets.forEach((t) => {
    assert.equal(t.f.length, 5);
    assert.equal(t.b.length, 2);
    const key = t.f.join(',') + '|' + t.b.join(',');
    assert.ok(!seen.has(key));
    seen.add(key);
  });
});

test('预算反推：20 元最多 10 注，预算内全复式全部生成', () => {
  const sel = {
    front: { lucky: [], drag: [1, 2, 3, 4, 5, 6, 7, 8] },
    back: { lucky: [], drag: [1, 2, 3, 4] }
  };
  const info = Core.budgetInfo(sel, DLT_CFG, 20);
  assert.equal(info.valid, true);
  assert.equal(info.maxNotes, 10);
  assert.equal(info.totalCombinations, 336);
  assert.equal(info.withinBudget, false);
  const res = Core.generateBudget(sel, DLT_CFG, { budget: 20, strategy: 'random' });
  assert.equal(res.ok, true);
  assert.equal(res.tickets.length, 10);
  assert.equal(new Set(res.tickets.map((t) => t.f.join(',') + '|' + t.b.join(','))).size, 10);

  const enough = Core.generateBudget(sel, DLT_CFG, { budget: 1000 });
  assert.equal(enough.ok, true);
  assert.equal(enough.tickets.length, 336);
  assert.equal(enough.withinBudget, true);
});

test('两页均已接入实验室脚本与入口', () => {
  const pages = [
    { file: '大乐透历史数据分析.html', app: 'js/dlt-app.js' },
    { file: '双色球历史数据分析.html', app: 'js/ssq-app.js' }
  ];
  pages.forEach(({ file, app }) => {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    assert.ok(html.includes('id="pickLab"'), file + ' 缺少 pickLab');
    assert.ok(html.includes('id="pickCheckResult"'), file + ' 缺少 pickCheckResult');
    assert.ok(html.includes('选号玩法实验室'), file + ' 标题未更新');
    assert.ok(html.indexOf('js/pick-lab-core.js') < html.indexOf('js/pick-lab.js'), file + ' 脚本顺序错误');
    assert.ok(html.indexOf('js/pick-lab.js') < html.indexOf(app), file + ' 实验室脚本应在 app 前');
    const code = fs.readFileSync(path.join(ROOT, 'js/game-app.js'), 'utf8') + '\n' + fs.readFileSync(path.join(ROOT, app), 'utf8');
    assert.ok(code.includes('initPickLab'), app + ' 未初始化实验室');
    assert.ok(code.includes('pickCheckResult'), app + ' 未使用独立对照区域');
    const lab = fs.readFileSync(path.join(ROOT, 'js/pick-lab.js'), 'utf8');
    ['复式', '胆拖', '预算'].forEach((label) => {
      assert.ok(lab.includes(label), '实验室缺少买法：' + label);
    });
  });
});


test('v2：固定号 + 随机补号生成一张复式号码（6+3 / 6+4 / 任意几加几）', () => {
  const sel64 = {
    front: { fixed: [1, 2], fill: 4 },
    back: { fixed: [1, 2], fill: 2 }
  };
  const p64 = Core.planChoice('compound', sel64, DLT_CFG);
  assert.equal(p64.valid, true);
  assert.equal(p64.totalFront, 6);
  assert.equal(p64.totalBack, 4);
  assert.equal(p64.notes, 36);
  assert.equal(p64.cost, 72);

  const sel63 = {
    front: { fixed: [1, 2], fill: 4 },
    back: { fixed: [1, 2], fill: 1 }
  };
  const p63 = Core.planChoice('compound', sel63, DLT_CFG);
  assert.equal(p63.valid, true);
  assert.equal(p63.totalFront, 6);
  assert.equal(p63.totalBack, 3);
  assert.equal(p63.notes, 18);
  assert.equal(p63.cost, 36);

  const sel74 = {
    front: { fixed: [1, 2], fill: 5 },
    back: { fixed: [1, 2], fill: 2 }
  };
  const p74 = Core.planChoice('compound', sel74, DLT_CFG);
  assert.equal(p74.valid, true);
  assert.equal(p74.totalFront, 7);
  assert.equal(p74.totalBack, 4);
  assert.equal(p74.notes, 126);
  assert.equal(p74.cost, 252);

  const g = Core.generateChoice('compound', sel64, DLT_CFG);
  assert.equal(g.ok, true);
  assert.equal(g.tickets.length, 36);
  assert.equal(new Set(g.tickets.map((t) => t.f.join(',') + '|' + t.b.join(','))).size, 36);
  assert.ok(g.set.front.includes(1) && g.set.front.includes(2));
  assert.ok(g.set.back.includes(1) && g.set.back.includes(2));
  g.tickets.forEach((t) => {
    assert.equal(t.f.length, 5);
    assert.equal(t.b.length, 2);
    t.f.forEach((n) => assert.ok(g.set.front.includes(n)));
    t.b.forEach((n) => assert.ok(g.set.back.includes(n)));
  });
});

test('v2：双色球固定红蓝球 + 随机补号', () => {
  const sel = {
    front: { fixed: [1, 2], fill: 4 },
    back: { fixed: [1, 2], fill: 2 }
  };
  const p = Core.planChoice('compound', sel, SSQ_CFG);
  assert.equal(p.valid, true);
  assert.equal(p.totalFront, 6);
  assert.equal(p.totalBack, 4);
  assert.equal(p.notes, 4);
  assert.equal(p.cost, 8);

  const g = Core.generateChoice('compound', sel, SSQ_CFG);
  assert.equal(g.ok, true);
  assert.equal(g.tickets.length, 4);
  assert.ok(g.set.front.includes(1) && g.set.front.includes(2));
  assert.ok(g.set.back.includes(1) && g.set.back.includes(2));
  g.tickets.forEach((t) => {
    assert.equal(t.f.length, 6);
    assert.equal(t.b.length, 1);
    t.f.forEach((n) => assert.ok(g.set.front.includes(n)));
    t.b.forEach((n) => assert.ok(g.set.back.includes(n)));
  });
});

test('v2：胆拖固定号作胆、随机补号作拖', () => {
  const sel = {
    front: { fixed: [1, 2], fill: 4 },
    back: { fixed: [1, 2], fill: 0 }
  };
  const p = Core.planChoice('dantuo', sel, DLT_CFG);
  assert.equal(p.valid, true);
  assert.equal(p.totalFront, 6);
  assert.equal(p.totalBack, 2);
  assert.equal(p.notes, 4);
  assert.equal(p.cost, 8);

  const g = Core.generateChoice('dantuo', sel, DLT_CFG);
  assert.equal(g.ok, true);
  assert.equal(g.tickets.length, 4);
  g.tickets.forEach((t) => {
    assert.equal(t.f.length, 5);
    assert.ok(t.f.includes(1) && t.f.includes(2));
    assert.equal(t.b.length, 2);
  });

  const bad = Core.planChoice('dantuo', {
    front: { fixed: [1, 2], fill: 4 },
    back: { fixed: [1, 2], fill: 2 }
  }, DLT_CFG);
  assert.equal(bad.valid, false, '胆码已满时不应再补拖码');
});

test('v2：预算模式按固定号和最多补号自动缩减', () => {
  const sel = {
    front: { fixed: [1, 2], fill: 4 },
    back: { fixed: [1, 2], fill: 2 }
  };
  const p20 = Core.planChoice('budget', sel, DLT_CFG, { budget: 20 });
  assert.equal(p20.valid, true);
  assert.equal(p20.fill.front, 3);
  assert.equal(p20.fill.back, 2);
  assert.equal(p20.totalFront, 5);
  assert.equal(p20.totalBack, 4);
  assert.equal(p20.notes, 6);
  assert.equal(p20.cost, 12);
  assert.equal(p20.capped, true);

  const p1000 = Core.planChoice('budget', sel, DLT_CFG, { budget: 1000 });
  assert.equal(p1000.valid, true);
  assert.equal(p1000.fill.front, 4);
  assert.equal(p1000.fill.back, 2);
  assert.equal(p1000.notes, 36);
  assert.equal(p1000.cost, 72);
  assert.equal(p1000.capped, false);

  const g = Core.generateChoice('budget', sel, DLT_CFG, { budget: 20 });
  assert.equal(g.ok, true);
  assert.equal(g.tickets.length, 6);
  assert.equal(g.plan.cost, 12);
});

test('v2：固定号刚好满足最低要求时生成 1 注，不强制补号', () => {
  const compound = Core.planChoice('compound', {
    front: { fixed: [1, 2, 3, 4, 5], fill: 0 },
    back: { fixed: [1, 2], fill: 0 }
  }, DLT_CFG);
  assert.equal(compound.valid, true);
  assert.equal(compound.totalFront, 5);
  assert.equal(compound.totalBack, 2);
  assert.equal(compound.notes, 1);
  assert.equal(compound.cost, 2);

  const dantuo = Core.planChoice('dantuo', {
    front: { fixed: [1, 2, 3, 4, 5], fill: 0 },
    back: { fixed: [1, 2], fill: 0 }
  }, DLT_CFG);
  assert.equal(dantuo.valid, true);
  assert.equal(dantuo.notes, 1);
  assert.equal(dantuo.cost, 2);
  const res = Core.generateChoice('dantuo', {
    front: { fixed: [1, 2, 3, 4, 5], fill: 0 },
    back: { fixed: [1, 2], fill: 0 }
  }, DLT_CFG);
  assert.equal(res.ok, true);
  assert.equal(res.tickets.length, 1);
  assert.deepEqual(res.tickets[0].f, [1, 2, 3, 4, 5]);
  assert.deepEqual(res.tickets[0].b, [1, 2]);
});

test('v2：胆码已满时补拖码、补号低于最低时明确拒绝', () => {
  const dantuoFull = Core.planChoice('dantuo', {
    front: { fixed: [1, 2, 3, 4, 5], fill: 1 },
    back: { fixed: [1, 2], fill: 0 }
  }, DLT_CFG);
  assert.equal(dantuoFull.valid, false);
  assert.ok(dantuoFull.errors.some((e) => e.includes('最多还能补')));

  const tooFew = Core.planChoice('compound', {
    front: { fixed: [1, 2], fill: 0 },
    back: { fixed: [1, 2], fill: 0 }
  }, DLT_CFG);
  assert.equal(tooFew.valid, false);
  assert.ok(tooFew.errors.some((e) => e.includes('还需随机补')));
});

test('v2：乱序固定号按升序进入方案', () => {
  const p = Core.planChoice('compound', {
    front: { fixed: [9, 1, 5], fill: 2 },
    back: { fixed: [7, 2], fill: 1 }
  }, DLT_CFG);
  assert.equal(p.valid, true);
  assert.deepEqual(p.fixed.front, [1, 5, 9]);
  assert.deepEqual(p.fixed.back, [2, 7]);
  assert.equal(p.totalFront, 5);
  assert.equal(p.totalBack, 3);
  assert.equal(p.notes, 3);
  assert.equal(p.cost, 6);
});
