/*
 * 新浪源适配器测试
 *
 * GitHub Actions runner 访问体彩官网 / 中彩网会被 WAF 拦截，新浪公开接口可直连。
 * 这里锁定「列表 → 逐期详情 → 完整行」的增量链路，防止 CI 自动更新再次退化。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Shared = require('../js/dlt-shared.js');
const Sources = require('../js/dlt-sources.js');

const ROOT = path.join(__dirname, '..');
const rows = Shared.parseDataFileText(fs.readFileSync(path.join(ROOT, 'data.js'), 'utf8'));
const latest = rows[0];

function json(obj) {
  return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify(obj)) });
}

test('新浪源：列表 + 详情可生成与官网一致的完整行', async () => {
  const original = global.fetch;
  const calls = [];
  global.fetch = (url) => {
    const u = String(url);
    calls.push(u);
    if (u.indexOf('cat1=gameOpenList') >= 0) {
      return json({
        result: {
          data: [{ issueNo: latest[0], openTime: latest[1] + ' 21:25:00', redResults: latest[2].map(String), blueResults: latest[3].map(String) }],
          pagination: { totalCount: rows.length },
          status: { code: 0 }
        }
      });
    }
    if (u.indexOf('cat1=gameOpenInfo') >= 0) {
      return json({
        result: {
          data: {
            issueNo: latest[0],
            openTime: latest[1] + ' 21:25:00',
            redResults: latest[2].map(String),
            blueResults: latest[3].map(String),
            poolMoney: String(latest[4]),
            saleMoney: String(latest[5]),
            prizeList: latest[6].map((p) => ({
              prizeDesc: p[0].indexOf('(追加)') >= 0 ? '追加' + p[0].replace('(追加)', '') : p[0],
              prizeCount: String(p[1]),
              prizeMoney: String(p[2])
            }))
          }
        }
      });
    }
    return Promise.reject(new Error('unexpected ' + u));
  };

  try {
    // 去掉最新一期，模拟「仓库落后一期」的 CI 场景
    const res = await Sources.update({ existingRows: rows.slice(1), sources: ['sina'], full: false, timeout: 3000 });
    assert.equal(res.source, 'sina');
    assert.equal(res.mode, 'incremental');
    assert.equal(res.added, 1);
    assert.equal(res.rows.length, rows.length);
    assert.deepEqual(res.rows[0], latest);
    assert.ok(calls.some((u) => u.indexOf('cat1=gameOpenInfo') >= 0), '应逐期拉取详情补齐奖池 / 销量 / 奖级');
  } finally {
    global.fetch = original;
  }
});
