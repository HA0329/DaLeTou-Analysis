/*
 * 双色球历史数据分析 —— 数据更新脚本（命令行入口）
 *
 * 用法：
 *   node update-ssq.js             增量更新（新增期次 + 最近 500 期详情）
 *   node update-ssq.js --full      全量重建
 *   node update-ssq.js --check     只检查，不写入
 *   node update-ssq.js --json      输出机器可读摘要
 *
 * 数据源：新浪彩票公开接口（与页面「在线更新」共用 js/ssq-sources.js 的 sina 适配器）
 *   列表 cat1=gameOpenList&lottoType=101（含期号、日期、红球、蓝球）
 *   详情 cat1=gameOpenInfo&lottoType=101（奖池、销量、奖级）
 *
 * 校验与数据文件格式统一由 js/ssq-shared.js（规则源 js/game-rules.js）提供。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const Shared = require('./js/ssq-shared.js');
const Sources = require('./js/ssq-sources.js');

const DATA_FILE = path.join(__dirname, 'ssq-data.js');
const BACKUP_FILE = path.join(__dirname, 'ssq-data.js.bak');
const DETAIL_LIMIT = 500;
const PAGE_SIZE = 100;
const CONCURRENCY = 10;

const args = process.argv.slice(2);
const isFull = args.includes('--full');
const isCheck = args.includes('--check');
const asJson = args.includes('--json');

const SINA = Sources.ADAPTERS.sina;
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function assertList(list) {
  if (!Array.isArray(list) || !list.length) throw new Error('列表为空');
  const seen = new Set();
  for (const d of list) {
    const issue = String(d.issueNo || '');
    if (!/^\d{7}$/.test(issue)) throw new Error('期号异常：' + issue);
    if (seen.has(issue)) throw new Error('期号重复：' + issue);
    seen.add(issue);
    if (!/^\d{4}-\d{2}-\d{2}/.test(String(d.openTime || ''))) throw new Error('日期异常：' + issue);
    const red = d.redResults;
    const blue = d.blueResults;
    if (!Array.isArray(red) || red.length !== 6) throw new Error('红球异常：' + issue);
    if (!Array.isArray(blue) || blue.length !== 1) throw new Error('蓝球异常：' + issue);
    const nums = red.map(Number);
    if (nums.some((n) => !Number.isInteger(n) || n < 1 || n > 33)) throw new Error('红球范围异常：' + issue);
    if (nums.some((n, i) => i > 0 && n <= nums[i - 1])) throw new Error('红球未升序：' + issue);
    const b = Number(blue[0]);
    if (!Number.isInteger(b) || b < 1 || b > 16) throw new Error('蓝球范围异常：' + issue);
  }
}

function toRow(d, detail) {
  const red = d.redResults.map(Number);
  const blue = d.blueResults.map(Number);
  const pool = detail ? Number(detail.poolMoney) || 0 : 0;
  const sales = detail ? Number(detail.saleMoney) || 0 : 0;
  const prizes = detail && Array.isArray(detail.prizeList)
    ? detail.prizeList.map((p) => [String(p.prizeDesc || ''), Number(p.prizeCount) || 0, Number(p.prizeMoney) || 0])
      .filter((p) => p[0] && p[1] >= 0)
    : [];
  return [String(d.issueNo), String(d.openTime).slice(0, 10), red, blue, pool, sales, prizes];
}

function parseExisting() {
  if (!fs.existsSync(DATA_FILE)) return null;
  try {
    const rows = Shared.parseDataFileText(fs.readFileSync(DATA_FILE, 'utf8'));
    if (!Array.isArray(rows) || rows.length < 100) return null;
    return rows;
  } catch (e) {
    return null;
  }
}

function validateRows(rows) {
  return Shared.assertRows(rows, { min: 100 });
}

async function fetchAllList(onProgress) {
  const firstRaw = await SINA.request(1, { pageSize: PAGE_SIZE, timeout: 15000 });
  const first = SINA.parse(firstRaw);
  const paging = (firstRaw && firstRaw.result && firstRaw.result.pagination) || {};
  const totalPage = Number(paging.totalPage) || Math.max(1, Math.ceil((first.total || first.list.length) / PAGE_SIZE));
  let all = first.list.slice();
  for (let page = 2; page <= totalPage; page++) {
    const raw = await SINA.request(page, { pageSize: PAGE_SIZE, timeout: 15000 });
    const pageData = SINA.parse(raw).list;
    all = all.concat(pageData);
    if (onProgress) onProgress(page, totalPage);
    await sleep(80);
  }
  // 去重并按最新在前排序
  const map = new Map();
  for (const d of all) map.set(String(d.issueNo), d);
  return Array.from(map.values()).sort((a, b) => String(b.issueNo).localeCompare(String(a.issueNo)));
}

async function fetchDetails(issues, onProgress) {
  const out = new Map();
  let done = 0;
  async function worker(queue) {
    while (queue.length) {
      const issue = queue.shift();
      try {
        const detail = await SINA.detail(issue, { timeout: 15000, retries: 2 });
        if (detail && String(detail.issueNo) === String(issue)) out.set(String(issue), detail);
      } catch (e) {
        // 单期详情失败不阻塞整体；保留列表号码，奖池/奖级留空
      }
      done++;
      if (onProgress && done % 10 === 0) onProgress(done, issues.length);
    }
  }
  const queue = issues.slice();
  const workers = [];
  for (let i = 0; i < CONCURRENCY; i++) workers.push(worker(queue));
  await Promise.all(workers);
  return out;
}

async function main() {
  const existing = isFull ? null : parseExisting();
  if (existing) validateRows(existing);

  if (!asJson) console.log('抓取双色球开奖列表…');
  const list = await fetchAllList((page, total) => {
    if (!asJson) process.stdout.write('\r  列表：' + page + ' / ' + total + ' 页');
  });
  if (!asJson) process.stdout.write('\n');
  assertList(list);

  // 需要详情的期次：最近 DETAIL_LIMIT 期；若已有详情则跳过，减少请求
  const oldMap = new Map((existing || []).map((r) => [String(r[0]), r]));
  const recent = list.slice(0, DETAIL_LIMIT);
  const needDetail = recent
    .filter((d) => {
      const old = oldMap.get(String(d.issueNo));
      return !(old && (Number(old[4]) > 0 || Number(old[5]) > 0 || (Array.isArray(old[6]) && old[6].length)));
    })
    .map((d) => String(d.issueNo));

  if (!asJson) console.log('补全最近 ' + DETAIL_LIMIT + ' 期详情（需请求 ' + needDetail.length + ' 期）…');
  const details = await fetchDetails(needDetail, (done, total) => {
    if (!asJson) process.stdout.write('\r  详情：' + done + ' / ' + total + ' 期');
  });
  if (!asJson) process.stdout.write('\n');

  const rows = list.map((d) => {
    const issue = String(d.issueNo);
    let detail = details.get(issue);
    if (!detail) {
      const old = oldMap.get(issue);
      if (old && Array.isArray(old[6]) && old[6].length) {
        return [issue, String(d.openTime).slice(0, 10), d.redResults.map(Number), d.blueResults.map(Number), old[4] || 0, old[5] || 0, old[6]];
      }
    }
    return toRow(d, detail);
  });

  validateRows(rows);

  const added = existing ? rows.filter((r) => !oldMap.has(String(r[0]))).length : rows.length;
  const summary = {
    ok: true,
    updated: false,
    mode: existing ? 'incremental' : 'full',
    source: 'sina',
    sourceName: '新浪彩票',
    added,
    rows: rows.length,
    latest: rows[0][0],
    latestDate: rows[0][1],
    range: rows[rows.length - 1][0] + ' ～ ' + rows[0][0]
  };

  if (isCheck) {
    if (asJson) console.log(JSON.stringify(summary));
    else console.log('检查完成：共 ' + rows.length + ' 期（' + summary.range + '），新增 ' + added + ' 期，未写入。');
    return;
  }

  if (existing && !added && needDetail.length === 0) {
    if (asJson) console.log(JSON.stringify(summary));
    else console.log('已是最新（第 ' + rows[0][0] + ' 期，' + rows[0][1] + '）。');
    return;
  }

  if (fs.existsSync(DATA_FILE)) fs.copyFileSync(DATA_FILE, BACKUP_FILE);
  const meta = {
    version: 1,
    generatedAt: new Date().toISOString(),
    source: 'sina',
    sourceName: '新浪彩票',
    count: rows.length,
    latest: rows[0][0],
    latestDate: rows[0][1],
    detailFrom: recent.length ? recent[recent.length - 1].issueNo : null
  };
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, Shared.dataFileContent(rows, meta), 'utf8');
  summary.updated = true;
  fs.renameSync(tmp, DATA_FILE);
  const back = Shared.parseDataFileText(fs.readFileSync(DATA_FILE, 'utf8'));
  validateRows(back);

  if (asJson) console.log(JSON.stringify(summary));
  else console.log('完成：共 ' + rows.length + ' 期（' + summary.range + '），新增 ' + added + ' 期 → ' + DATA_FILE);
}

main().catch((e) => {
  console.error('失败：' + e.message);
  process.exit(1);
});