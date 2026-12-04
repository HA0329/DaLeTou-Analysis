/*
 * SsqShared — 双色球数据分析：通用基础工具（浏览器 / Node 共用，零依赖）
 *
 * 双色球规则：红球 01–33 选 6，蓝球 01–16 选 1；周二 / 周四 / 周日 21:15 开奖。
 * 奖级：一等奖 6+1、二等奖 6+0（浮动）；三等奖 5+1（3000 元）；
 *       四等奖 5+0 / 4+1（200 元）；五等奖 4+0 / 3+1（10 元）；
 *       六等奖 2+1 / 1+1 / 0+1（5 元）。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SsqShared = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- 常量 ----------
  var FRONT_MAX = 33, BACK_MAX = 16;          // 红球 01–33、蓝球 01–16
  var FRONT_PICK = 6, BACK_PICK = 1;          // 单注基本投注个数
  var FRONT_MAX_PICK = 20, BACK_MAX_PICK = 16; // 复式投注个数上限（双色球规则）
  var DRAW_WEEKDAYS = [0, 2, 4];               // 开奖日：周日 / 周二 / 周四
  var DRAW_HOUR = 21, DRAW_MINUTE = 15;        // 开奖时间 21:15（20:00 停售）
  var WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  // ---------- 奖级 ----------
  // 9 个中奖条件 → 6 个奖级
  var PRIZE_PREFIX = {
    '6+1': 1,
    '6+0': 2,
    '5+1': 3,
    '5+0': 4, '4+1': 4,
    '4+0': 5, '3+1': 5,
    '2+1': 6, '1+1': 6, '0+1': 6
  };
  var PRIZE_BASE = { 3: 3000, 4: 200, 5: 10, 6: 5 };
  var PRIZE_NAME = { 1: '一等奖', 2: '二等奖', 3: '三等奖', 4: '四等奖', 5: '五等奖', 6: '六等奖' };
  var PRIZE_COND = { 1: '6+1', 2: '6+0', 3: '5+1', 4: '5+0 / 4+1', 5: '4+0 / 3+1', 6: '2+1 / 1+1 / 0+1' };
  // 特别规定期间的福运奖：奖池 ≥15 亿时启动，3+0 单注 5 元，奖池 <3 亿后停止。
  // 是否启用必须以当期开奖公告是否列出「福运奖」为准，不能只看当前奖池。
  var FUYUN = { level: 7, name: '福运奖', cond: '3+0', base: 5, start: 1500000000, stop: 300000000 };

  function prizeLevelByHit(mF, mB) { return PRIZE_PREFIX[mF + '+' + mB] || 0; }
  function prizeFixedMoney(level) { return level >= 3 ? PRIZE_BASE[level] : 0; }

  // ---------- 数字 / 文本格式化 ----------
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function fmtPct(x) { return (x * 100).toFixed(2) + '%'; }
  function fmtYi(n) { return (Number(n) / 100000000).toFixed(2) + ' 亿'; }
  function fmtMoney(n) {
    n = Number(n) || 0;
    if (n <= 0) return '—';
    if (n >= 100000000) return (n / 100000000).toFixed(2) + ' 亿元';
    if (n >= 10000) return (n / 10000).toFixed(1) + ' 万元';
    return n.toLocaleString('zh-CN') + ' 元';
  }
  function fmtNum(n) { return n ? Number(n).toLocaleString('zh-CN') : '—'; }

  function fmtDate(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function weekdayName(dateStr) {
    var d = new Date(String(dateStr).replace(/-/g, '/'));
    return isNaN(d.getTime()) ? '' : WEEKDAYS[d.getDay()];
  }

  // ---------- 开奖时间推算 ----------
  function isDrawDay(d) { return DRAW_WEEKDAYS.indexOf(d.getDay()) >= 0; }

  function nextDrawInfo(now) {
    var base = now ? new Date(now) : new Date();
    for (var i = 0; i < 8; i++) {
      var d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i, DRAW_HOUR, DRAW_MINUTE, 0, 0);
      if (isDrawDay(d) && d.getTime() > base.getTime()) {
        return { time: d, label: fmtDate(d) + '（' + WEEKDAYS[d.getDay()] + '）' };
      }
    }
    return null;
  }

  function prevDrawInfo(now) {
    var base = now ? new Date(now) : new Date();
    for (var i = 0; i < 8; i++) {
      var d = new Date(base.getFullYear(), base.getMonth(), base.getDate() - i, DRAW_HOUR, DRAW_MINUTE, 0, 0);
      if (isDrawDay(d) && d.getTime() <= base.getTime()) {
        return { time: d, label: fmtDate(d) + '（' + WEEKDAYS[d.getDay()] + '）' };
      }
    }
    return null;
  }

  // ---------- 最新一期 / 指定期次的统一上下文 ----------
  // 奖池时点口径集中在此：开奖前奖池 = 上一期开奖后滚存；
  // 开奖后奖池 = 下一期开奖前奖池。福运奖是否执行以当期公告是否列出为准。
  function findDrawIndex(rows, ref) {
    if (!rows || !rows.length) return -1;
    if (typeof ref === 'number') return ref >= 0 && ref < rows.length ? ref : -1;
    var issue = ref && typeof ref === 'object' ? ref[0] : ref;
    issue = String(issue == null ? '' : issue);
    for (var i = 0; i < rows.length; i++) if (String(rows[i][0]) === issue) return i;
    return -1;
  }

  function buildDrawContext(rows, ref, meta) {
    var idx = findDrawIndex(rows, ref);
    if (idx < 0) return null;
    var draw = rows[idx];
    var prev = idx + 1 < rows.length ? rows[idx + 1] : draw;
    var afterPool = Number(draw[4]) || 0;
    var prePool = Number(prev[4]);
    if (!isFinite(prePool) || prePool <= 0) prePool = afterPool;
    var issue = String(draw[0] == null ? '' : draw[0]);
    var prizes = Array.isArray(draw[6]) ? draw[6] : [];
    var fuyun = prizes.some(function (p) { return String(p[0]).indexOf('福运奖') >= 0; });
    var nextFuyun = fuyun ? afterPool >= FUYUN.stop : afterPool >= FUYUN.start;
    var fuyunReason = fuyun
      ? (afterPool >= FUYUN.stop ? '本期已执行，开奖后奖池仍≥3亿元，下一期继续执行' : '本期已执行，但开奖后奖池<3亿元，下一期停止')
      : (afterPool >= FUYUN.start ? '开奖后奖池≥15亿元，下一期启动' : '开奖后奖池<15亿元，下一期不启动');
    return {
      draw: draw, latest: draw, prev: prev,
      issue: issue, date: draw[1],
      nextIssue: /^\d+$/.test(issue) ? String(Number(issue) + 1) : '',
      prePool: prePool, afterPool: afterPool,
      sales: Number(draw[5]) || 0,
      prizes: prizes,
      fuyun: fuyun,
      nextFuyun: nextFuyun,
      fuyunReason: fuyunReason,
      generatedAt: meta && meta.generatedAt ? meta.generatedAt : '',
      fetchedAt: meta && meta.fetchedAt ? meta.fetchedAt : null
    };
  }

  function buildLatestContext(rows, meta) {
    return buildDrawContext(rows, 0, meta);
  }

  // ---------- 可复现随机数 ----------
  function mulberry32(seed) {
    var a = (seed >>> 0) || 1;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function sampleUniform(pool, k, rng) {
    rng = rng || Math.random;
    var items = pool.slice(), out = [];
    while (out.length < k && items.length) {
      var i = Math.floor(rng() * items.length);
      out.push(items[i]);
      items.splice(i, 1);
    }
    return out.sort(function (a, b) { return a - b; });
  }

  function sampleWeighted(pool, weights, k, rng) {
    rng = rng || Math.random;
    var items = pool.slice(), out = [];
    var wOf = typeof weights === 'function' ? weights : function (n) { return weights[n]; };
    while (out.length < k && items.length) {
      var tot = 0, ws = [], i, w;
      for (i = 0; i < items.length; i++) { w = Number(wOf(items[i])) || 0; ws.push(w); tot += w; }
      var chosen = items.length - 1;
      if (tot > 0) {
        var r = rng() * tot, acc = 0;
        for (i = 0; i < items.length; i++) { acc += ws[i]; if (r <= acc) { chosen = i; break; } }
      } else {
        chosen = Math.floor(rng() * items.length);
      }
      out.push(items[chosen]);
      items.splice(chosen, 1);
    }
    return out.sort(function (a, b) { return a - b; });
  }

  function comb(n, k) {
    if (k < 0 || k > n || n < 0) return 0;
    var r = 1;
    for (var i = 0; i < k; i++) r = r * (n - i) / (i + 1);
    return Math.round(r);
  }

  // ---------- 数据行 ----------
  // [期号, 开奖日期, 红球[6], 蓝球[1], 奖池(开奖后滚存), 销量, 开奖公告[[奖级,注数,单注奖金],...]]
  function assertRows(rows, opts) {
    opts = opts || {};
    if (!Array.isArray(rows)) throw new Error('数据不是数组');
    var min = opts.min == null ? 1 : opts.min;
    if (rows.length < min) throw new Error('数据异常：期数过少（' + rows.length + ' < ' + min + '）');
    var seen = Object.create(null);
    for (var idx = 0; idx < rows.length; idx++) {
      var r = rows[idx];
      if (!Array.isArray(r) || r.length < 4) throw new Error('第 ' + (idx + 1) + ' 行格式异常');
      var issue = String(r[0]);
      if (!/^\d{7}$/.test(issue)) throw new Error('期号格式异常：' + r[0]);
      if (seen[issue]) throw new Error('期号重复：' + issue);
      seen[issue] = true;
      if (!/^\d{4}-\d{2}-\d{2}/.test(String(r[1]))) throw new Error('开奖日期格式异常：' + issue + ' → ' + r[1]);
      if (!Array.isArray(r[2]) || r[2].length !== FRONT_PICK) throw new Error('红球异常：' + issue);
      if (!Array.isArray(r[3]) || r[3].length !== BACK_PICK) throw new Error('蓝球异常：' + issue);
      var i, n;
      for (i = 0; i < FRONT_PICK; i++) {
        n = Number(r[2][i]);
        if (!Number.isInteger(n) || n < 1 || n > FRONT_MAX || (i > 0 && n <= Number(r[2][i - 1]))) throw new Error('红球异常：' + issue);
      }
      for (i = 0; i < BACK_PICK; i++) {
        n = Number(r[3][i]);
        if (!Number.isInteger(n) || n < 1 || n > BACK_MAX || (i > 0 && n <= Number(r[3][i - 1]))) throw new Error('蓝球异常：' + issue);
      }
      if (r[4] !== undefined && r[4] !== null && (!Number.isFinite(Number(r[4])) || Number(r[4]) < 0)) throw new Error('奖池异常：' + issue);
      if (r[5] !== undefined && r[5] !== null && (!Number.isFinite(Number(r[5])) || Number(r[5]) < 0)) throw new Error('销量异常：' + issue);
      if (r[6] !== undefined && r[6] !== null) {
        if (!Array.isArray(r[6])) throw new Error('公告异常：' + issue);
        for (var p = 0; p < r[6].length; p++) {
          var row = r[6][p];
          if (!Array.isArray(row) || row.length < 3) throw new Error('公告条目异常：' + issue);
          if (typeof row[0] !== 'string' || !row[0]) throw new Error('公告奖级异常：' + issue);
          if (!Number.isInteger(Number(row[1])) || Number(row[1]) < 0) throw new Error('公告注数异常：' + issue);
          if (!Number.isFinite(Number(row[2])) || Number(row[2]) < 0) throw new Error('公告奖金异常：' + issue);
        }
      }
    }
    for (var q = 1; q < rows.length; q++) {
      if (String(rows[q][0]) >= String(rows[q - 1][0])) {
        throw new Error('期号未按降序排列：' + rows[q - 1][0] + ' → ' + rows[q][0]);
      }
    }
    return true;
  }

  function mergeRows(newRows, oldRows) {
    var seen = Object.create(null), clean = [];
    oldRows.forEach(function (r) { seen[String(r[0])] = true; });
    newRows.forEach(function (r) {
      var k = String(r[0]);
      if (seen[k]) return;
      seen[k] = true;
      clean.push(r);
    });
    var merged = clean.concat(oldRows);
    merged.sort(function (a, b) { return String(b[0]) < String(a[0]) ? -1 : String(b[0]) > String(a[0]) ? 1 : 0; });
    return merged;
  }

  function dataFileContent(rows, meta) {
    meta = meta || {};
    var latest = rows[0] || [];
    var metaObj = {
      version: 1,
      generatedAt: meta.generatedAt || new Date().toISOString(),
      source: meta.source || 'sina',
      sourceName: meta.sourceName || '新浪彩票',
      count: rows.length,
      latest: String(latest[0] || ''),
      latestDate: String(latest[1] || ''),
      detailFrom: meta.detailFrom || null
    };
    return [
      '// 双色球历史开奖数据（自动生成，请勿手动编辑）',
      '// 数据来源：' + metaObj.sourceName + '；格式：SSQ_RAW_DATA + SSQ_DATA_META',
      '// 每期为 [期号, 开奖日期, 红球[6], 蓝球[1], 奖池, 销量, 开奖公告[[奖级,注数,单注奖金],...]]',
      '// 最新一期：第 ' + latest[0] + ' 期（' + latest[1] + '），共 ' + rows.length + ' 期',
      'var SSQ_RAW_DATA = ' + JSON.stringify(rows) + ';',
      'var SSQ_DATA_META = ' + JSON.stringify(metaObj) + ';',
      ''
    ].join('\n');
  }

  function parseDataMetaText(content) {
    var m = String(content).match(/var SSQ_DATA_META = (\{[\s\S]*?\});/);
    if (!m) return null;
    try { return JSON.parse(m[1]); } catch (e) { return null; }
  }

  function parseDataFileText(content) {
    var marker = 'var SSQ_RAW_DATA = ';
    var start = String(content).indexOf(marker);
    if (start < 0) throw new Error('ssq-data.js 中未找到 SSQ_RAW_DATA 标记');
    var arrStart = start + marker.length;
    var depth = 0, arrEnd = -1;
    for (var i = arrStart; i < content.length; i++) {
      var ch = content[i];
      if (ch === '[') depth++;
      else if (ch === ']') { depth--; if (depth === 0) { arrEnd = i; break; } }
    }
    if (arrEnd < 0) throw new Error('ssq-data.js 数据块不完整');
    var parsed = JSON.parse(content.slice(arrStart, arrEnd + 1));
    if (!Array.isArray(parsed)) throw new Error('ssq-data.js 数据块不是数组');
    return parsed;
  }

  // ---------- 输入解析 ----------
  function parseNumsInput(str, max, min, maxCount, label) {
    var arr = String(str == null ? '' : str).trim().split(/[\s,，、]+/).filter(Boolean).map(function (x) {
      var n = parseInt(x, 10);
      if (isNaN(n) || n < 1 || n > max) throw new Error(label + '号码需在 1–' + max + ' 之间：' + x);
      return n;
    });
    if (arr.length < min) throw new Error(label + '至少需要 ' + min + ' 个号码');
    if (arr.length > maxCount) throw new Error(label + '号码太多（复式最多 ' + maxCount + ' 个）');
    if (new Set(arr).size !== arr.length) throw new Error(label + '号码不能重复');
    return arr.sort(function (a, b) { return a - b; });
  }

  // ---------- CSV ----------
  function csvCell(v) {
    var s = String(v == null ? '' : v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function buildCsv(header, rows) {
    var lines = [header.map(csvCell).join(',')];
    rows.forEach(function (r) { lines.push(r.map(csvCell).join(',')); });
    return '\ufeff' + lines.join('\r\n');
  }

  return {
    FRONT_MAX: FRONT_MAX, BACK_MAX: BACK_MAX,
    FRONT_PICK: FRONT_PICK, BACK_PICK: BACK_PICK,
    FRONT_MAX_PICK: FRONT_MAX_PICK, BACK_MAX_PICK: BACK_MAX_PICK,
    DRAW_WEEKDAYS: DRAW_WEEKDAYS, WEEKDAYS: WEEKDAYS,
    DRAW_HOUR: DRAW_HOUR, DRAW_MINUTE: DRAW_MINUTE,
    PRIZE_PREFIX: PRIZE_PREFIX, PRIZE_BASE: PRIZE_BASE,
    PRIZE_NAME: PRIZE_NAME, PRIZE_COND: PRIZE_COND,
    FUYUN: FUYUN,
    buildDrawContext: buildDrawContext, buildLatestContext: buildLatestContext,
    prizeLevelByHit: prizeLevelByHit, prizeFixedMoney: prizeFixedMoney,
    pad2: pad2, esc: esc,
    fmtPct: fmtPct, fmtYi: fmtYi, fmtMoney: fmtMoney, fmtNum: fmtNum,
    fmtDate: fmtDate, weekdayName: weekdayName,
    isDrawDay: isDrawDay, nextDrawInfo: nextDrawInfo, prevDrawInfo: prevDrawInfo,
    mulberry32: mulberry32, sampleUniform: sampleUniform, sampleWeighted: sampleWeighted, comb: comb,
    assertRows: assertRows, mergeRows: mergeRows,
    dataFileContent: dataFileContent, parseDataFileText: parseDataFileText, parseDataMetaText: parseDataMetaText,
    parseNumsInput: parseNumsInput, buildCsv: buildCsv
  };
});
