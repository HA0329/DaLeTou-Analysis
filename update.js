/*
 * 大乐透历史数据分析 —— 数据更新脚本（命令行入口）
 *
 * 用法：
 *   node update.js                 自动选源增量更新（仅拉取缺失的新期次）
 *   node update.js --full          强制全量重建（从官网抓取全部历史）
 *   node update.js --check         只检查是否有新数据，不写入
 *   node update.js --source=zhcw   指定数据源（sina / sporttery / zhcw）
 *   node update.js --browser       直连失败时启用无头浏览器兜底（CI 用）
 *
 * 数据源：
 *   sina       新浪彩票公开接口（字段完整，GitHub Actions 可直连；仅增量）
 *   sporttery  中国体育彩票官网（官方接口，国内网络优先）
 *   zhcw       中彩网公开接口（字段完整，可绕开机房 IP 对官网的拦截）
 *   browser    无头 Chromium 打开中彩网后在其页面上下文请求接口（需 playwright）
 *
 * 抓取 → 校验 → 合并写入同目录 data.js，并保留 data.js.bak 备份。
 * 与页面上的「🔄 在线更新」共用 js/dlt-sources.js，行为完全一致。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const Shared = require('./js/dlt-shared.js');
const Sources = require('./js/dlt-sources.js');

const NODE_MAJOR = parseInt(process.versions.node.split('.')[0], 10);
if (NODE_MAJOR < 18) {
  console.error('需要 Node.js ≥ 18（当前 ' + process.versions.node + '）：本脚本依赖全局 fetch 抓取数据，请先升级 Node.js。');
  process.exit(1);
}

const DATA_FILE = path.join(__dirname, 'data.js');
const BACKUP_FILE = path.join(__dirname, 'data.js.bak');

const args = process.argv.slice(2);
const isFull = args.includes('--full');
const isCheck = args.includes('--check');
const asJson = args.includes('--json');
const allowBrowser = args.includes('--browser') || args.includes('--force-browser') || process.env.DLT_BROWSER_FALLBACK === '1';
const forceBrowser = args.includes('--force-browser');
const sourceArg = (function () {
  const hit = args.find((a) => a.startsWith('--source='));
  return hit ? hit.slice('--source='.length) : '';
})();
if (sourceArg && !Sources.ADAPTERS[sourceArg]) {
  console.error('未知数据源：' + sourceArg + '（可选：' + Sources.SOURCE_ORDER.join(' / ') + '）');
  process.exit(1);
}

// 读取 data.js 现有数据（缺失或损坏时返回 null，调用方回退全量抓取）
function readExisting() {
  if (!fs.existsSync(DATA_FILE)) return null;
  try {
    const parsed = Shared.parseDataFileText(fs.readFileSync(DATA_FILE, 'utf8'));
    if (Array.isArray(parsed) && parsed.length >= 100) {
      Shared.assertRows(parsed, { min: 100 });
      return parsed;
    }
  } catch (e) {
    console.warn('现有 data.js 读取失败（' + e.message + '），将改为全量抓取。');
  }
  return null;
}

function writeDataFile(rows, meta) {
  if (fs.existsSync(DATA_FILE)) fs.copyFileSync(DATA_FILE, BACKUP_FILE);
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, Shared.dataFileContent(rows, meta), 'utf8');
  fs.renameSync(tmp, DATA_FILE);
  // 自校验：重读并核对期数，确保写出的文件可被页面解析
  const back = Shared.parseDataFileText(fs.readFileSync(DATA_FILE, 'utf8'));
  if (back.length !== rows.length) throw new Error('自校验失败：期数不一致 ' + back.length + ' vs ' + rows.length);
  Shared.assertRows(back, { min: 100 });
}

function logProgress(done, total) {
  if (asJson) return;
  if (total) process.stdout.write('\r  抓取中：' + done + ' / ' + total + ' 期');
  else process.stdout.write('\r  抓取中：' + done + ' 期');
}

async function main() {
  const existing = isFull ? null : readExisting();
  const full = isFull || !existing;
  if (!asJson) {
    if (existing) {
      console.log('现有数据：' + existing.length + ' 期，最新 ' + existing[0][0] + '（' + existing[0][1] + '）');
    } else {
      console.log('data.js 不可用' + (isFull ? '（--full）' : '') + '，执行全量抓取…');
    }
  }

  let result;
  try {
    result = await Sources.update({
      existingRows: existing || [],
      sources: sourceArg ? [sourceArg] : undefined,
      full: full,
      maxNewPages: 6,
      allowBrowser: allowBrowser,
      forceBrowser: forceBrowser,
      browserPages: full ? 0 : 3,
      onProgress: logProgress,
      onSourceError: function (id, err) {
        if (!asJson) console.log('\n  数据源 ' + id + ' 不可用：' + err.message);
      }
    });
  } catch (e) {
    console.error('\n失败：' + e.message);
    if (e.details) e.details.forEach((d) => console.error('  - ' + d.name + '：' + d.message));
    process.exit(1);
  }

  if (!asJson) process.stdout.write('\n');

  if (result.mode === 'none') {
    if (asJson) {
      console.log(JSON.stringify({
        ok: true, updated: false, mode: 'none', source: result.source, sourceName: result.sourceName,
        added: 0, rows: result.rows.length, latest: result.rows[0][0], latestDate: result.rows[0][1]
      }));
    } else {
      console.log('已是最新（最新 ' + result.rows[0][0] + ' 期，' + result.rows[0][1] + '），无需更新。');
    }
    return;
  }

  const range = result.rows[result.rows.length - 1][0] + ' ～ ' + result.rows[0][0];
  const modeText = result.mode === 'full' ? '全量重建' : '增量更新';
  const summary = {
    ok: true,
    updated: !isCheck,
    mode: result.mode,
    source: result.source,
    sourceName: result.sourceName,
    added: result.added,
    rows: result.rows.length,
    latest: result.rows[0][0],
    latestDate: result.rows[0][1],
    range: range
  };

  if (isCheck) {
    if (asJson) console.log(JSON.stringify(summary));
    else console.log('检查完成：' + modeText + '，共 ' + result.rows.length + ' 期（' + range + '），数据源 ' + result.sourceName + '，未写入文件（--check）。');
    return;
  }

  writeDataFile(result.rows, {
    source: result.source,
    sourceName: result.sourceName,
    generatedAt: new Date().toISOString()
  });

  if (asJson) {
    console.log(JSON.stringify(summary));
    return;
  }
  console.log('完成：' + modeText + '，共 ' + result.rows.length + ' 期（' + range + '）' +
    (result.added ? '，本次新增 ' + result.added + ' 期' : '') + ' → ' + DATA_FILE);
  console.log('数据源：' + result.sourceName + '（' + result.source + '）；已备份原文件 → ' + path.basename(BACKUP_FILE));
}

main().catch((e) => { console.error('失败：' + e.message); process.exit(1); });
