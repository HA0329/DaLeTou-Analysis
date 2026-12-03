/*
 * latest.json 轻量清单：页面（尤其 file://）只读检查的入口。
 * 这里校验它与两个数据文件完全一致，避免 Actions 提交了旧清单。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const DltShared = require('../js/dlt-shared.js');
const SsqShared = require('../js/ssq-shared.js');

const ROOT = path.join(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'latest.json'), 'utf8'));

function read(file, shared) {
  const rows = shared.parseDataFileText(fs.readFileSync(path.join(ROOT, file), 'utf8'));
  return { latest: String(rows[0][0]), latestDate: String(rows[0][1]), count: rows.length };
}

test('latest.json 结构与两个数据文件一致', () => {
  assert.equal(manifest.version, 1);
  assert.ok(manifest.updatedAt && !isNaN(Date.parse(manifest.updatedAt)));

  const dlt = read('data.js', DltShared);
  assert.equal(manifest.dlt.latest, dlt.latest);
  assert.equal(manifest.dlt.latestDate, dlt.latestDate);
  assert.equal(manifest.dlt.count, dlt.count);

  const ssq = read('ssq-data.js', SsqShared);
  assert.equal(manifest.ssq.latest, ssq.latest);
  assert.equal(manifest.ssq.latestDate, ssq.latestDate);
  assert.equal(manifest.ssq.count, ssq.count);
});

test('latest.json 不含完整开奖数据，保持轻量', () => {
  assert.ok(fs.statSync(path.join(ROOT, 'latest.json')).size < 2048);
  assert.equal(manifest.dlt.rows, undefined);
  assert.equal(manifest.ssq.rows, undefined);
});
