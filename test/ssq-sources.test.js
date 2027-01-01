/*
 * 双色球在线更新契约：官网优先、仓库兜底，且顶部按钮与大乐透对齐。
 *
 * 说明：这里不访问真实官网，用最小 fetch 桩锁定数据源字段映射和增量合并；
 * 浏览器 JSONP 路径由页面手工验收覆盖。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Shared = require('../js/ssq-shared.js');
const Sources = require('../js/ssq-sources.js');

const ROOT = path.join(__dirname, '..');
const rows = Shared.parseDataFileText(fs.readFileSync(path.join(ROOT, 'ssq-data.js'), 'utf8'));
const latest = rows[0];

function cwlItem(row) {
  const special2 = row[6].find((p) => p[0] === '二等奖特别奖') || ['', 0, 0];
  const special6 = row[6].find((p) => p[0] === '六等奖翻番奖') || ['', 0, 0];
  const grades = row[6].filter((p) => !/特别奖|翻番奖/.test(p[0]));
  return {
    code: row[0],
    date: row[1] + '(日)',
    red: row[2].join(','),
    blue: row[3].join(','),
    sales: String(row[5]),
    poolmoney: String(row[4]),
    z2add: String(special2[1]),
    m2add: String(special2[2]),
    zj6: String(special6[1]),
    mj6: String(special6[2]),
    prizegrades: grades.map((p, i) => ({
      type: i + 1,
      typenum: String(p[1]),
      typemoney: String(p[2])
    })).concat([{ type: 7, typenum: '', typemoney: '' }])
  };
}

test('福彩官网字段 → ssq-data.js 紧凑行（奖级顺序一致）', () => {
  const row = Sources.cwlToRow(cwlItem(latest));
  assert.deepEqual(row, latest);
});

test('福彩官网号码异常时拒绝写入', () => {
  const bad = cwlItem(latest);
  bad.red = '01,02';
  assert.throws(() => Sources.cwlToRow(bad), /开奖号码异常/);
});

test('官网增量合并：已有最新期时不重复请求、不改变数据', async () => {
  const originalFetch = global.fetch;
  let calls = 0;
  global.fetch = async (url) => {
    calls++;
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ state: 0, result: [cwlItem(latest)] })
    };
  };
  try {
    const res = await Sources.update({ existingRows: rows, sources: ['cwl'], cwlBase: 'https://example.test/ssq-api' });
    assert.equal(res.mode, 'none');
    assert.equal(res.added, 0);
    assert.equal(res.rows.length, rows.length);
    assert.equal(calls, 1, '探测到最新期已存在后不应再翻页');
  } finally {
    global.fetch = originalFetch;
  }
});

test('官网增量合并：本地缺最新一期时补 1 期并保持降序', async () => {
  const originalFetch = global.fetch;
  const old = rows.slice(1);
  global.fetch = async () => ({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ state: 0, result: [cwlItem(latest)] })
  });
  try {
    const res = await Sources.update({ existingRows: old, sources: ['cwl'], cwlBase: 'https://example.test/ssq-api' });
    assert.equal(res.mode, 'incremental');
    assert.equal(res.added, 1);
    assert.equal(res.rows[0][0], latest[0]);
    assert.equal(res.rows.length, rows.length);
    assert.equal(res.sourceName, '中国福彩官网');
  } finally {
    global.fetch = originalFetch;
  }
});

test('双色球 HTML / JS 按钮与数据源契约', () => {
  const html = fs.readFileSync(path.join(ROOT, '双色球历史数据分析.html'), 'utf8');
  const app = fs.readFileSync(path.join(ROOT, 'js/game-app.js'), 'utf8') + '\n' + fs.readFileSync(path.join(ROOT, 'js/ssq-app.js'), 'utf8');
  const server = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  assert.match(html, /id="btnUpdate"[^>]*>在线更新</);
  assert.match(html, /id="btnSaveData"[^>]*>写入数据</);
  assert.match(html, /id="btnReset"[^>]*>内置数据</);
  assert.match(html, /js\/ssq-sources\.js/);
  assert.match(app, /Sources\.update\(/);
  assert.match(app, /function loadLatestDataJs\(\)/);
  assert.match(app, /save-ssq-data/);
  assert.match(app, /btnSaveData/);
  assert.match(server, /pathname === '\/ssq-api'/);
  assert.match(server, /pathname === '\/save-ssq-data'/);
  assert.match(server, /SsqShared\.assertRows/);
});

test('在线比对：核对近期期号，返回本地缺期（在线有、本地无）', async () => {
  const originalFetch = global.fetch;
  // 用真实数据里的「次新一期」当缺期样本：本地数据去掉这一期，在线列表却包含它（避免硬编码期号随数据更新失效）
  const missingRow = rows[1];
  const localWithout = rows.filter((r) => r[0] !== missingRow[0]);
  const online = [cwlItem(latest), cwlItem(missingRow)];
  global.fetch = async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ state: 0, result: online }) });
  try {
    const v = await Sources.verifyContinuity(localWithout, { sources: ['cwl'], cwlBase: 'https://example.test/ssq-api' });
    assert.equal(v.online, true);
    assert.deepEqual(v.missing, [missingRow[0]]);
    assert.equal(v.sourceName, '中国福彩官网');
  } finally {
    global.fetch = originalFetch;
  }
});

test('在线比对：全部源不可用时降级为 online:false 并给出原因', async () => {
  const originalFetch = global.fetch;
  global.fetch = async () => { throw new Error('网络不可用'); };
  try {
    const v = await Sources.verifyContinuity(rows, { sources: ['cwl'], cwlBase: 'https://example.test/ssq-api' });
    assert.equal(v.online, false);
    assert.ok(v.reason && v.reason.length > 0);
  } finally {
    global.fetch = originalFetch;
  }
});
