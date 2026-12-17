/*
 * 生成 latest.json —— 页面启动时的轻量版本清单。
 *
 * 由 update-data.yml / update-ssq-data.yml 在写入数据文件后调用；
 * 页面（尤其是 file:// 本地打开）只需请求几百字节即可判断是否有新一期，
 * 不必每次拉取 800KB 的 data.js / ssq-data.js。
 *
 * 输出结构：
 * {
 *   "version": 1,
 *   "updatedAt": "2026-12-04T...Z",
 *   "dlt": { "latest": "26138", "latestDate": "2026-12-02", "count": 2956, ... },
 *   "ssq": { "latest": "2026138", "latestDate": "2026-12-01", "count": 3535, ... }
 * }
 */
'use strict';

const fs = require('fs');
const path = require('path');
const DltShared = require('../js/dlt-shared.js');
const SsqShared = require('../js/ssq-shared.js');

const ROOT = path.join(__dirname, '..');
const OUT_FILE = path.join(ROOT, 'latest.json');

function readLottery(file, shared, metaKey) {
  const filePath = path.join(ROOT, file);
  if (!fs.existsSync(filePath)) throw new Error('缺少数据文件：' + file);
  const text = fs.readFileSync(filePath, 'utf8');
  const rows = shared.parseDataFileText(text);
  shared.assertRows(rows, { min: 100 });
  const meta = shared.parseDataMetaText(text) || {};
  const latest = rows[0] || [];
  return {
    latest: String(latest[0] || meta.latest || ''),
    latestDate: String(latest[1] || meta.latestDate || ''),
    count: rows.length,
    source: String(meta.source || ''),
    sourceName: String(meta.sourceName || ''),
    generatedAt: String(meta.generatedAt || '')
  };
}

function newestIso(values) {
  let best = '';
  for (const value of values) {
    if (!value) continue;
    const t = Date.parse(value);
    if (!isNaN(t) && (!best || t > Date.parse(best))) best = value;
  }
  return best || new Date().toISOString();
}

function main() {
  const dlt = readLottery('data.js', DltShared, 'DATA_META');
  const ssq = readLottery('ssq-data.js', SsqShared, 'SSQ_DATA_META');
  if (!dlt.latest || !ssq.latest) throw new Error('数据文件缺少最新期号');

  const out = {
    version: 1,
    updatedAt: newestIso([dlt.generatedAt, ssq.generatedAt]),
    dlt,
    ssq
  };

  const json = JSON.stringify(out, null, 2) + '\n';
  const old = fs.existsSync(OUT_FILE) ? fs.readFileSync(OUT_FILE, 'utf8') : '';
  if (old === json) {
    console.log('latest.json 无变化：大乐透 ' + dlt.latest + '，双色球 ' + ssq.latest);
    return;
  }
  const tmp = OUT_FILE + '.tmp';
  fs.writeFileSync(tmp, json, 'utf8');
  fs.renameSync(tmp, OUT_FILE);
  console.log('已写入 latest.json：大乐透 ' + dlt.latest + '（' + dlt.count + ' 期），双色球 ' + ssq.latest + '（' + ssq.count + ' 期）');
}

try {
  main();
} catch (e) {
  console.error('生成 latest.json 失败：' + e.message);
  process.exit(1);
}
