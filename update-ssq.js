/*
 * 双色球历史数据分析 —— 数据更新脚本
 *
 * 用法：
 *   node update-ssq.js             增量更新（新增期次 + 最近 500 期详情）
 *   node update-ssq.js --full      全量重建
 *   node update-ssq.js --check     只检查，不写入
 *   node update-ssq.js --json      输出机器可读摘要
 *
 * 数据源：新浪彩票公开接口
 *   列表 cat1=gameOpenList&lottoType=101（含期号、日期、红球、蓝球）
 *   详情 cat1=gameOpenInfo&lottoType=101（奖池、销量、奖级）
 *
 * 列表接口一次返回号码，历史全量只需约 36 个请求；详情只为最近 DETAIL_LIMIT 期补齐。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const DATA_FILE = path.join(__dirname, 'ssq-data.js');
const BACKUP_FILE = path.join(__dirname, 'ssq-data.js.bak');
const API = 'https://mix.lottery.sina.com.cn/gateway/index/entry';
const COMMON = 'format=json&__caller__=wap&__version__=1.0.0&__verno__=10000&dpc=1';
const DETAIL_LIMIT = 500;
const PAGE_SIZE = 100;
const CONCURRENCY = 10;

const args = process.argv.slice(2);
const isFull = args.includes('--full');
const isCheck = args.includes('--check');
const asJson = args.includes('--json');

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function request(cat1, extra, timeout = 15000) {
  const url = API + '?' + COMMON + '&cat1=' + cat1 + '&' + extra;
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    try {
      const res = await fetch(url, {
        signal: ctrl.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
          'Referer': 'https://sports.sina.com.cn/'
        }
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const json = await res.json();
      if (!json || !json.result || !json.result.data) throw new Error('接口返回结构异常');
      return json.result;
    } catch (e) {
      lastErr = e;
      await sleep(400 * (attempt + 1));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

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
    const txt = fs.readFileSync(DATA_FILE, 'utf8');
    const marker = 'var SSQ_RAW_DATA = ';
    const start = txt.indexOf(marker);
    if (start < 0) return null;
    const jsonStart = start + marker.length;
    const jsonEnd = txt.indexOf(';\n', jsonStart);
    if (jsonEnd < 0) return null;
    const rows = JSON.parse(txt.slice(jsonStart, jsonEnd));
    if (!Array.isArray(rows) || rows.length < 100) return null;
    return rows;
  } catch (e) {
    return null;
  }
}

function validateRows(rows) {
  if (!Array.isArray(rows) || rows.length < 100) throw new Error('期数过少：' + (rows && rows.length));
  const seen = new Set();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (!Array.isArray(r) || r.length < 4) throw new Error('行格式异常：' + i);
    const issue = String(r[0]);
    if (!/^\d{7}$/.test(issue)) throw new Error('期号异常：' + issue);
    if (seen.has(issue)) throw new Error('期号重复：' + issue);
    seen.add(issue);
    if (!/^\d{4}-\d{2}-\d{2}/.test(String(r[1]))) throw new Error('日期异常：' + issue);
    if (!Array.isArray(r[2]) || r[2].length !== 6) throw new Error('红球数量异常：' + issue);
    if (!Array.isArray(r[3]) || r[3].length !== 1) throw new Error('蓝球数量异常：' + issue);
    for (let j = 0; j < 6; j++) {
      const n = Number(r[2][j]);
      if (!Number.isInteger(n) || n < 1 || n > 33 || (j > 0 && n <= Number(r[2][j - 1]))) throw new Error('红球异常：' + issue);
    }
    const b = Number(r[3][0]);
    if (!Number.isInteger(b) || b < 1 || b > 16) throw new Error('蓝球异常：' + issue);
    if (r[4] != null && (!Number.isFinite(Number(r[4])) || Number(r[4]) < 0)) throw new Error('奖池异常：' + issue);
    if (r[5] != null && (!Number.isFinite(Number(r[5])) || Number(r[5]) < 0)) throw new Error('销量异常：' + issue);
    if (r[6] != null) {
      if (!Array.isArray(r[6])) throw new Error('奖级异常：' + issue);
      for (const p of r[6]) {
        if (!Array.isArray(p) || p.length < 3 || typeof p[0] !== 'string') throw new Error('奖级条目异常：' + issue);
      }
    }
  }
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) >= String(rows[i - 1][0])) throw new Error('期号未降序：' + rows[i - 1][0] + ' → ' + rows[i][0]);
  }
}

function dataFileContent(rows, meta) {
  return '// 双色球历史开奖数据（自动生成，请勿手动编辑）\n' +
    '// 数据来源：新浪彩票公开接口；格式：SSQ_RAW_DATA + SSQ_DATA_META\n' +
    '// 每期为 [期号, 开奖日期, 红球[6], 蓝球[1], 奖池, 销量, 开奖公告[[奖级,注数,单注奖金],...]]\n' +
    '// 最新一期：第 ' + rows[0][0] + ' 期（' + rows[0][1] + '），共 ' + rows.length + ' 期\n' +
    'var SSQ_RAW_DATA = ' + JSON.stringify(rows) + ';\n' +
    'var SSQ_DATA_META = ' + JSON.stringify(meta) + ';\n';
}

async function fetchAllList(onProgress) {
  const first = await request('gameOpenList', 'lottoType=101&paginationType=1&page=1&pageSize=' + PAGE_SIZE);
  // 新浪返回结构：{ data:[...], pagination:{...} }
  const data = first.data || [];
  const paging = first.pagination || {};
  const totalPage = Number(paging.totalPage) || 1;
  let all = data.slice();
  for (let page = 2; page <= totalPage; page++) {
    const r = await request('gameOpenList', 'lottoType=101&paginationType=1&page=' + page + '&pageSize=' + PAGE_SIZE);
    const pageData = r.data || [];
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
        const d = await request('gameOpenInfo', 'lottoType=101&issueNo=' + encodeURIComponent(issue));
        const detail = d.data || d;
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
  fs.writeFileSync(tmp, dataFileContent(rows, meta), 'utf8');
  summary.updated = true;
  fs.renameSync(tmp, DATA_FILE);
  const back = parseExisting();
  validateRows(back);

  if (asJson) console.log(JSON.stringify(summary));
  else console.log('完成：共 ' + rows.length + ' 期（' + summary.range + '），新增 ' + added + ' 期 → ' + DATA_FILE);
}

main().catch((e) => {
  console.error('失败：' + e.message);
  process.exit(1);
});
