/*
 * 最新一期统一上下文：奖池时点 / 下一期期号 / 福运奖状态。
 * 所有页面文案都应从这里取数，避免各面板各算一套。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const DltShared = require('../js/dlt-shared.js');
const SsqShared = require('../js/ssq-shared.js');

test('大乐透：8.04 亿是本期开奖前，7.20 亿是本期开奖后 / 下期开奖前', () => {
  const rows = [
    ['26138', '2026-12-02', [5, 6, 8, 17, 19], [6, 8], 720239183.45, 327001655, []],
    ['26137', '2026-11-30', [1, 6, 10, 17, 26], [2, 5], 804357889.68, 331984813, []]
  ];
  const ctx = DltShared.buildLatestContext(rows, { generatedAt: '2026-12-03T16:07:18.952Z' });
  assert.equal(ctx.issue, '26138');
  assert.equal(ctx.nextIssue, '26139');
  assert.equal(ctx.prePool, 804357889.68);
  assert.equal(ctx.afterPool, 720239183.45);
  assert.equal(ctx.upgraded, true, '26138 期开奖前 ≥8 亿');
  assert.equal(ctx.nextUpgraded, false, '26139 期开奖前 7.20 亿 <8 亿');
  assert.equal(ctx.generatedAt, '2026-12-03T16:07:18.952Z');
  assert.equal(DltShared.buildLatestContext([], {}), null);
});

test('大乐透：指定期次上下文按上一期滚动奖池计算', () => {
  const rows = [
    ['26138', '2026-12-02', [5, 6, 8, 17, 19], [6, 8], 720239183.45, 327001655, []],
    ['26137', '2026-11-30', [1, 6, 10, 17, 26], [2, 5], 804357889.68, 331984813, []]
  ];
  const ctx = DltShared.buildDrawContext(rows, '26137');
  assert.equal(ctx.issue, '26137');
  assert.equal(ctx.prePool, 804357889.68, '最早一期没有上一期时用自身开奖后奖池兜底');
  assert.equal(DltShared.buildDrawContext(rows, '99999'), null);
});

test('双色球：福运奖按当期公告判断，并按 3 亿 / 15 亿决定下一期', () => {
  const base = ['2026016', '2026-02-05', [4, 5, 9, 10, 27, 30], [13], 2811000000, 365000000, [['福运奖', 1, 5]]];
  const active = SsqShared.buildLatestContext([base]);
  assert.equal(active.fuyun, true);
  assert.equal(active.nextFuyun, true, '开奖后仍 ≥3 亿，继续执行');
  assert.match(active.fuyunReason, /继续执行/);

  const stop = SsqShared.buildLatestContext([
    ['2026075', '2026-07-02', [8, 12, 18, 21, 24, 30], [1], 283183968, 0, [['福运奖', 1, 5]]]
  ]);
  assert.equal(stop.fuyun, true);
  assert.equal(stop.nextFuyun, false, '开奖后 <3 亿，下一期停止');
  assert.match(stop.fuyunReason, /停止/);

  const start = SsqShared.buildLatestContext([
    ['2026139', '2026-12-03', [2, 8, 15, 16, 23, 32], [3], 1600000000, 416088038, [['六等奖', 1, 5]]]
  ]);
  assert.equal(start.fuyun, false);
  assert.equal(start.nextFuyun, true, '开奖后 ≥15 亿，下一期启动');
  assert.match(start.fuyunReason, /启动/);

  const idle = SsqShared.buildLatestContext([
    ['2026139', '2026-12-03', [2, 8, 15, 16, 23, 32], [3], 1174551972, 416088038, [['六等奖', 1, 5]]]
  ]);
  assert.equal(idle.fuyun, false);
  assert.equal(idle.nextFuyun, false);
  assert.match(idle.fuyunReason, /不启动/);
});
