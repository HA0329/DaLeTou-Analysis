// 大乐透 / 双色球分析 - 本地服务器（零依赖，Node.js 内置模块）
//
// 职责：
//   1) 以 http://127.0.0.1:8123 提供本目录的静态页面与数据文件
//   2) /dlt-api    代理体彩官网接口（绕过浏览器 CORS / HTTP/2 限制）
//   3) /ssq-api    代理福彩官网接口（绕过浏览器 CORS，供双色球「在线更新」）
//   4) /save-data  把页面抓取的最新数据写回同目录 data.js（浏览器无本地写权限）
//   5) /save-ssq-data  把双色球最新数据写回同目录 ssq-data.js
//   6) /health     健康检查（便于脚本或前端判断服务器是否就绪）
//
// 仅监听 127.0.0.1，仅本机可访问；端口可用环境变量 PORT 覆盖。
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { spawn } = require('child_process');
const Shared = require('./js/dlt-shared.js');
const SsqShared = require('./js/ssq-shared.js');

const NODE_MAJOR = parseInt(process.versions.node.split('.')[0], 10);
if (NODE_MAJOR < 18) {
  console.warn('⚠️ 当前 Node.js 版本为 ' + process.versions.node + '（需要 ≥ 18）：全局 fetch 不可用，' +
    '「在线更新」与「写入数据文件」将无法工作。请升级 Node.js（仅浏览静态页面不受影响）。');
}

const ROOT = __dirname;
const PORT = parseInt(process.env.PORT, 10) || 8123;
const HOST = process.env.HOST || '127.0.0.1';
const INDEX = '大乐透历史数据分析.html';   // 首页（UTF-8 文件名）
const DATA_FILE = 'data.js';
const BACKUP_FILE = 'data.js.bak';
const SSQ_DATA_FILE = 'ssq-data.js';
const SSQ_BACKUP_FILE = 'ssq-data.js.bak';
const SPORTTERY_BASE = 'https://webapi.sporttery.cn/gateway/lottery/getHistoryPageListV1.qry';
const CWL_BASE = 'https://www.cwl.gov.cn/cwl_admin/front/cwlkj/search/kjxx/findDrawNotice';
const MAX_BODY = 8e6;                       // /save-data 请求体上限
const MAX_COMPRESS = 8e6;                   // 超过此大小不做压缩
const ALLOWED_API_PARAMS = ['gameNo', 'provinceId', 'pageSize', 'isVerify', 'pageNo'];
const ALLOWED_SSQ_PARAMS = ['issueCount', 'issueStart', 'issueEnd', 'dayStart', 'dayEnd', 'pageNo', 'pageSize'];

// ---------- 本机长期运行：开奖后自动更新 ----------
// 默认关闭，启动页面.bat 会设置 AUTO_UPDATE=1；直接 node server.js 预览时不会写盘。
const AUTO_UPDATE = /^(1|true|yes|on)$/i.test(String(process.env.AUTO_UPDATE || '').trim());
const AUTO_STATE_FILE = path.join(ROOT, '.auto-update-state.json');
const AUTO_LOCK_FILE = path.join(ROOT, '.auto-update.lock');
const AUTO_LOG_DIR = path.join(ROOT, 'logs');
const AUTO_LOG_FILE = path.join(AUTO_LOG_DIR, 'auto-update.log');
const AUTO_KINDS = {
  dlt: { script: 'update.js', label: '大乐透', days: [1, 3, 6] },
  ssq: { script: 'update-ssq.js', label: '双色球', days: [0, 2, 4] }
};
let autoBusy = false;
let autoState = { lastCheck: null, lastRun: {}, lastResult: null };

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8', '.csv': 'text/csv; charset=utf-8'
};
const COMPRESSIBLE = /^(text\/|application\/(json|manifest\+json|javascript))/;

function log(...args) { console.log('[' + new Date().toLocaleTimeString('zh-CN') + ']', ...args); }
function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
  res.end(body);
}

// ---------- 自动更新调度（北京时间） ----------
function bjParts(date) {
  const d = new Date(date.getTime() + 8 * 3600 * 1000);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  return {
    dateKey: y + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day),
    weekday: d.getUTCDay(),
    minutes: d.getUTCHours() * 60 + d.getUTCMinutes()
  };
}

function autoLog(msg) {
  const line = '[' + new Date().toISOString() + '] ' + msg;
  console.log('[auto] ' + msg);
  try {
    fs.mkdirSync(AUTO_LOG_DIR, { recursive: true });
    fs.appendFileSync(AUTO_LOG_FILE, line + '\n', 'utf8');
  } catch (e) { /* 日志失败不影响更新 */ }
}

function readAutoState() {
  try {
    const st = JSON.parse(fs.readFileSync(AUTO_STATE_FILE, 'utf8'));
    if (st && typeof st === 'object') return {
      lastCheck: st.lastCheck || null,
      lastRun: st.lastRun && typeof st.lastRun === 'object' ? st.lastRun : {},
      lastResult: st.lastResult || null
    };
  } catch (e) { /* 首次运行 / 文件损坏 */ }
  return { lastCheck: null, lastRun: {}, lastResult: null };
}

function saveAutoState() {
  try {
    const tmp = AUTO_STATE_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(autoState, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, AUTO_STATE_FILE);
  } catch (e) { autoLog('保存状态失败：' + e.message); }
}

function parseSummary(text) {
  const lines = String(text || '').trim().split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      const obj = JSON.parse(lines[i]);
      if (obj && typeof obj === 'object') return obj;
    } catch (e) { /* 继续向上找 JSON 行 */ }
  }
  return null;
}

function runAutoUpdate(kind, slotKey) {
  if (!AUTO_UPDATE || autoBusy) return;
  const info = AUTO_KINDS[kind];
  if (!info) return;

  // 进程锁：防止 21:45 / 23:00 / 23:30 三个窗口或手动更新重叠写同一个数据文件。
  try {
    fs.writeFileSync(AUTO_LOCK_FILE, JSON.stringify({ pid: process.pid, kind, at: new Date().toISOString() }), { encoding: 'utf8', flag: 'wx' });
  } catch (e) {
    if (e.code === 'EEXIST') {
      try {
        const st = fs.statSync(AUTO_LOCK_FILE);
        if (Date.now() - st.mtimeMs > 30 * 60 * 1000) fs.unlinkSync(AUTO_LOCK_FILE);
      } catch (ignore) { /* 锁文件可能刚被删除 */ }
      autoLog('已有更新任务在运行，跳过 ' + info.label);
      return;
    }
    autoLog('创建更新锁失败（继续执行）：' + e.message);
  }

  autoBusy = true;
  autoLog('开始自动更新 ' + info.label + '（' + slotKey + '）…');
  let stdout = '';
  let stderr = '';
  let finished = false;

  function finish(err) {
    if (finished) return;
    finished = true;
    autoBusy = false;
    try { fs.unlinkSync(AUTO_LOCK_FILE); } catch (e) { /* 已不存在 */ }
    const summary = parseSummary(stdout);
    autoState.lastRun[kind] = slotKey;
    autoState.lastCheck = new Date().toISOString();
    autoState.lastResult = {
      kind,
      label: info.label,
      slot: slotKey,
      ok: !err,
      latest: summary && summary.latest ? String(summary.latest) : '',
      rows: summary && summary.rows ? Number(summary.rows) : null,
      added: summary && summary.added != null ? Number(summary.added) : null,
      error: err ? String(err.message || err).slice(0, 500) : ''
    };
    saveAutoState();
    if (err) autoLog('自动更新 ' + info.label + ' 失败：' + (err.message || err));
    else autoLog('自动更新 ' + info.label + ' 完成：最新 ' + (summary && summary.latest ? summary.latest : '未知') +
      (summary && summary.added ? '，新增 ' + summary.added + ' 期' : ''));
  }

  let child;
  try {
    child = spawn(process.execPath, [info.script, '--json'], {
      cwd: ROOT,
      env: Object.assign({}, process.env, { AUTO_UPDATE: '0' }),
      stdio: ['ignore', 'pipe', 'pipe']
    });
  } catch (e) {
    finish(e);
    return;
  }
  child.stdout.on('data', (d) => { stdout += d.toString(); });
  child.stderr.on('data', (d) => { stderr += d.toString(); });
  child.on('error', (e) => finish(e));
  child.on('close', (code) => {
    if (code !== 0) {
      const detail = stderr.trim().split(/\r?\n/).slice(-3).join(' | ');
      finish(new Error('退出码 ' + code + (detail ? '：' + detail : '')));
      return;
    }
    // 数据文件写完后同步 latest.json，保证 file:// 页面下次打开看到的是同一期。
    autoLog('数据文件已写入，生成 latest.json…');
    let genErr = '';
    const gen = spawn(process.execPath, ['tools/write-latest.js'], {
      cwd: ROOT,
      env: Object.assign({}, process.env, { AUTO_UPDATE: '0' }),
      stdio: ['ignore', 'ignore', 'pipe']
    });
    gen.stderr.on('data', (d) => { genErr += d.toString(); });
    gen.on('error', (e) => finish(e));
    gen.on('close', (gcode) => {
      if (gcode !== 0) {
        finish(new Error('latest.json 生成失败：' + (genErr.trim().split(/\r?\n/).slice(-2).join(' | ') || ('退出码 ' + gcode))));
      } else {
        finish(null);
      }
    });
  });
}

function maybeAutoUpdate() {
  if (!AUTO_UPDATE) return;
  const p = bjParts(new Date());
  autoState.lastCheck = new Date().toISOString();
  let slot = '';
  if (p.minutes >= 23 * 60 + 30) slot = '23:30';
  else if (p.minutes >= 23 * 60) slot = '23:00';
  else if (p.minutes >= 21 * 60 + 45) slot = '21:45';
  if (!slot) { saveAutoState(); return; }

  for (const kind of Object.keys(AUTO_KINDS)) {
    if (AUTO_KINDS[kind].days.indexOf(p.weekday) < 0) continue;
    const key = p.dateKey + ' ' + slot;
    if (autoState.lastRun[kind] === key) continue;
    runAutoUpdate(kind, key);
    return;
  }
  saveAutoState();
}

autoState = readAutoState();


// ---------- 体彩官网代理 ----------
// 浏览器直连官网会因 HTTP/2 被其 CDN 拒绝且受 CORS / Referer 限制；
// Node 端 fetch(undici) 走 HTTP/1.1 可正常访问。
// 只允许白名单参数，避免该接口被当成任意 URL 代理。
function proxyApi(req, res) {
  const qs = (req.url.split('?')[1] || '');
  const params = new URLSearchParams(qs);
  const safe = new URLSearchParams();
  for (const key of ALLOWED_API_PARAMS) {
    if (!params.has(key)) continue;
    const v = String(params.get(key));
    if (!/^\d{1,6}$/.test(v)) { json(res, 400, { ok: false, error: '参数 ' + key + ' 非法' }); return; }
    safe.set(key, v);
  }
  if (!safe.has('gameNo')) safe.set('gameNo', '85');
  const ac = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined;
  fetch(SPORTTERY_BASE + '?' + safe.toString(), {
    signal: ac,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Referer': 'https://static.sporttery.cn/',
      'Accept': 'application/json, text/javascript, */*; q=0.01',
      'Accept-Language': 'zh-CN,zh;q=0.9'
    }
  }).then((r) => r.text()).then((body) => {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
    res.end(body);
  }).catch((e) => {
    json(res, 502, { ok: false, error: '代理请求官网失败: ' + e.message });
  });
}

// ---------- 福彩官网代理（双色球） ----------
// 福彩官网接口不返回 CORS 头，浏览器直读会被拦截；本地服务器代取后再返回给页面。
// 只允许白名单参数，避免该接口被当成任意 URL 代理。
function proxySsqApi(req, res) {
  const qs = (req.url.split('?')[1] || '');
  const params = new URLSearchParams(qs);
  const safe = new URLSearchParams();
  safe.set('name', 'ssq');
  for (const key of ALLOWED_SSQ_PARAMS) {
    if (!params.has(key)) continue;
    const v = String(params.get(key)).trim();
    if (key === 'issueCount' || key === 'pageNo' || key === 'pageSize') {
      if (!/^\d{1,4}$/.test(v)) { json(res, 400, { ok: false, error: '参数 ' + key + ' 非法' }); return; }
    } else if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) {
      json(res, 400, { ok: false, error: '参数 ' + key + ' 非法' }); return;
    }
    safe.set(key, v);
  }
  if (!safe.has('issueCount')) safe.set('issueCount', '100');
  const ac = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined;
  fetch(CWL_BASE + '?' + safe.toString(), {
    signal: ac,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Referer': 'https://www.cwl.gov.cn/',
      'Accept': 'application/json, text/javascript, */*; q=0.01',
      'Accept-Language': 'zh-CN,zh;q=0.9'
    }
  }).then((r) => r.text()).then((body) => {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
    res.end(body);
  }).catch((e) => {
    json(res, 502, { ok: false, error: '代理请求福彩官网失败: ' + e.message });
  });
}

// ---------- 写回 data.js ----------
// 先校验（坏数据宁可不写），再写临时文件 + rename 原子替换，并保留一份 .bak 备份。
function saveData(req, res) {
  const chunks = [];
  let total = 0;
  let aborted = false;
  req.on('data', (c) => {
    if (aborted) return;
    total += c.length;
    if (total > MAX_BODY) { aborted = true; json(res, 413, { ok: false, error: '请求体过大（>' + MAX_BODY + ' 字节）' }); req.destroy(); return; }
    chunks.push(c);
  });
  req.on('end', () => {
    if (aborted) return;
    try {
      // 必须累积 Buffer 后一次性按 UTF-8 解码：逐块拼接会把跨块的中文字符解成乱码
      const rows = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      Shared.assertRows(rows, { min: 100 });
      const dataPath = path.join(ROOT, DATA_FILE);
      if (fs.existsSync(dataPath)) fs.copyFileSync(dataPath, path.join(ROOT, BACKUP_FILE));
      const tmpPath = dataPath + '.tmp';
      fs.writeFileSync(tmpPath, Shared.dataFileContent(rows), 'utf8');
      fs.renameSync(tmpPath, dataPath);
      log('已写入 ' + DATA_FILE + '：' + rows.length + ' 期，最新 ' + rows[0][0] + '（备份 → ' + BACKUP_FILE + '）');
      json(res, 200, { ok: true, count: rows.length, file: DATA_FILE, backup: BACKUP_FILE });
    } catch (e) {
      json(res, 400, { ok: false, error: e.message });
    }
  });
}

// ---------- 写回 ssq-data.js ----------
// 与 data.js 相同的安全策略：先校验（坏数据宁可不写），再临时文件 + rename 原子替换，保留 .bak。
function saveSsqData(req, res) {
  const chunks = [];
  let total = 0;
  let aborted = false;
  req.on('data', (c) => {
    if (aborted) return;
    total += c.length;
    if (total > MAX_BODY) { aborted = true; json(res, 413, { ok: false, error: '请求体过大（>' + MAX_BODY + ' 字节）' }); req.destroy(); return; }
    chunks.push(c);
  });
  req.on('end', () => {
    if (aborted) return;
    try {
      const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const rows = Array.isArray(payload) ? payload : (payload && payload.rows);
      const sourceName = (!Array.isArray(payload) && payload && payload.sourceName)
        ? String(payload.sourceName).slice(0, 30)
        : '在线更新';
      SsqShared.assertRows(rows, { min: 100 });
      const dataPath = path.join(ROOT, SSQ_DATA_FILE);
      if (fs.existsSync(dataPath)) fs.copyFileSync(dataPath, path.join(ROOT, SSQ_BACKUP_FILE));
      const tmpPath = dataPath + '.tmp';
      const meta = {
        source: 'online',
        sourceName: sourceName,
        detailFrom: rows.length > 500 ? rows[499][0] : null
      };
      fs.writeFileSync(tmpPath, SsqShared.dataFileContent(rows, meta), 'utf8');
      fs.renameSync(tmpPath, dataPath);
      log('已写入 ' + SSQ_DATA_FILE + '：' + rows.length + ' 期，最新 ' + rows[0][0] + '（备份 → ' + SSQ_BACKUP_FILE + '）');
      json(res, 200, { ok: true, count: rows.length, file: SSQ_DATA_FILE, backup: SSQ_BACKUP_FILE });
    } catch (e) {
      json(res, 400, { ok: false, error: e.message });
    }
  });
}

// ---------- 静态文件 ----------
function sendFile(req, res, file, stats) {
  const ext = path.extname(file).toLowerCase();
  const type = TYPES[ext] || 'application/octet-stream';
  const etag = '"' + stats.size.toString(16) + '-' + stats.mtimeMs.toString(16) + '"';
  const headers = { 'Content-Type': type, 'Cache-Control': 'no-cache', 'ETag': etag };
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, { 'ETag': etag, 'Cache-Control': 'no-cache' });
    res.end();
    return;
  }
  const accept = String(req.headers['accept-encoding'] || '');
  const useGzip = COMPRESSIBLE.test(type) && stats.size > 1024 && stats.size < MAX_COMPRESS && /\bgzip\b/.test(accept);
  if (useGzip) {
    headers['Content-Encoding'] = 'gzip';
    headers['Vary'] = 'Accept-Encoding';
  }
  res.writeHead(200, headers);
  if (req.method === 'HEAD') { res.end(); return; }
  const stream = fs.createReadStream(file);
  stream.on('error', () => { res.destroy(); });
  if (useGzip) stream.pipe(zlib.createGzip({ level: 6 })).pipe(res);
  else stream.pipe(res);
}

const server = http.createServer((req, res) => {
  let pathname;
  try { pathname = decodeURIComponent(req.url.split('?')[0]); } catch (e) { pathname = req.url.split('?')[0]; }

  if (pathname === '/dlt-api') { proxyApi(req, res); return; }
  if (pathname === '/ssq-api') { proxySsqApi(req, res); return; }
  if (pathname === '/save-data') {
    if (req.method !== 'POST') { json(res, 405, { ok: false, error: '请使用 POST' }); return; }
    saveData(req, res);
    return;
  }
  if (pathname === '/save-ssq-data') {
    if (req.method !== 'POST') { json(res, 405, { ok: false, error: '请使用 POST' }); return; }
    saveSsqData(req, res);
    return;
  }
  if (pathname === '/health') {
    let dataInfo = null;
    try {
      const st = fs.statSync(path.join(ROOT, DATA_FILE));
      dataInfo = { size: st.size, mtime: st.mtime.toISOString() };
    } catch (e) { dataInfo = null; }
    let ssqDataInfo = null;
    try {
      const st = fs.statSync(path.join(ROOT, SSQ_DATA_FILE));
      ssqDataInfo = { size: st.size, mtime: st.mtime.toISOString() };
    } catch (e) { ssqDataInfo = null; }
    json(res, 200, { ok: true, node: process.versions.node, port: PORT, data: dataInfo, ssqData: ssqDataInfo,
      autoUpdate: { enabled: AUTO_UPDATE, state: autoState } });
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') { json(res, 405, { ok: false, error: '方法不允许' }); return; }

  if (pathname === '/' || pathname === '') pathname = '/' + INDEX;
  const file = path.join(ROOT, pathname);
  // 防目录穿越
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) { res.writeHead(403); res.end('403'); return; }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 未找到: ' + pathname);
      return;
    }
    sendFile(req, res, file, st);
  });
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.log('服务器已在运行（端口 ' + PORT + '），直接打开浏览器即可：http://' + HOST + ':' + PORT + '/');
    process.exit(0);
  }
  console.error('服务器启动失败:', e.message);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log('大乐透分析已启动: http://' + HOST + ':' + PORT + '/');
  console.log('数据文件: ' + path.join(ROOT, DATA_FILE) + '（在线更新 / 写入数据文件均需通过本服务器打开页面）');
  if (AUTO_UPDATE) {
    console.log('本机自动更新已开启：开奖日 21:45 / 23:00 / 23:30 检查并写回数据；日志 logs/auto-update.log');
    setTimeout(maybeAutoUpdate, 2500);
    setInterval(maybeAutoUpdate, 5 * 60 * 1000);
  } else {
    console.log('本机自动更新未开启（设置 AUTO_UPDATE=1 或使用「启动页面.bat」开启）');
  }
});
