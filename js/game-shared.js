/*
 * GameShared — 由 GameRules 规则生成的基础工具（浏览器 / Node 共用，零依赖）
 *
 * 大乐透 / 双色球曾经各有一份 300 多行的 shared 工具，除规则常量外 95% 是复制粘贴。
 * 现在统一在这里由 create(game) 生成；js/dlt-shared.js 与 js/ssq-shared.js 只是薄包装，
 * 保持 window.DltShared / window.SsqShared 与 require('../js/dlt-shared.js') 的旧接口不变。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GameShared = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function create(G) {
    var FRONT_MAX = G.front.max, BACK_MAX = G.back.max;
    var FRONT_PICK = G.front.pick, BACK_PICK = G.back.pick;
    var FRONT_MAX_PICK = G.front.maxPick, BACK_MAX_PICK = G.back.maxPick;
    var DRAW_WEEKDAYS = G.draw.weekdays, DRAW_HOUR = G.draw.hour, DRAW_MINUTE = G.draw.minute;
    var WEEKDAYS = G.weekdays;
    var PREFIX = G.prize.prefix, BASE = G.prize.base;
    var NAME = G.prize.name, COND = G.prize.cond;
    var DF = G.dataFile;
    var issueRe = new RegExp('^\\d{' + G.issueDigits + '}$');

    // ---------- 奖级 ----------
    function prizeLevelByHit(mF, mB) { return PREFIX[mF + '+' + mB] || 0; }

    // 固定奖单注金额（一/二等奖为浮动奖金，返回 0）。
    // upgraded 仅对大乐透的 8 亿升级档生效；双色球没有升级档，第二参传了也会忽略。
    function prizeFixedMoney(level, upgraded) {
      if (!(level >= G.prize.fixedFrom)) return 0;
      if (G.fuyun && level === G.fuyun.level) return G.fuyun.base;
      return upgraded && G.prize.up ? G.prize.up[level] : BASE[level];
    }

    // ---------- 数字 / 文本格式化 ----------
    function pad2(n) { return n < 10 ? '0' + n : '' + n; }

    // HTML 转义：所有进入 innerHTML 的外部数据（官网奖级名、用户搜索词、期号等）都必须过一遍，
    // 否则「🎯 中奖查询」的搜索框或官网返回字段可注入脚本（DOM-based XSS）。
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
    // 缺失值语义：null 表示未公开 / 尚未确认；0 是真实零值；空串、占位符不参与金额统计。
    function isMissingValue(v) {
      if (v == null) return true;
      if (typeof v === 'number') return false;
      var s = String(v).trim().toLowerCase();
      return s === '' || s === '-' || s === '--' || s === '---' || s === 'null' || s === 'undefined' || s === 'unknown';
    }
    function parseOptionalNumber(v) {
      if (isMissingValue(v)) return null;
      var n = Number(String(v).replace(/,/g, ''));
      return Number.isFinite(n) && n >= 0 ? n : null;
    }
    function optionalMoneyText(n) { return n == null ? '—' : fmtMoney(n); }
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

    // 下一次开奖（严格晚于 now）；now 省略则取当前时间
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

    // 最近一次已到点的开奖（<= now）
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
    // 开奖后奖池 = 下一期开奖前奖池。避免 hero / 概览 / 公告 / 中奖查询各算一套。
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
      var afterPool = parseOptionalNumber(draw[4]);
      var prevPool = parseOptionalNumber(prev[4]);
      var prePool = prevPool == null ? afterPool : prevPool;
      var issue = String(draw[0] == null ? '' : draw[0]);
      var ctx = {
        draw: draw, latest: draw, prev: prev,
        issue: issue, date: draw[1],
        nextIssue: /^\d+$/.test(issue) ? String(Number(issue) + 1) : '',
        prePool: prePool, afterPool: afterPool,
        sales: parseOptionalNumber(draw[5]),
        generatedAt: meta && meta.generatedAt ? meta.generatedAt : '',
        fetchedAt: meta && meta.fetchedAt ? meta.fetchedAt : null
      };
      // 大乐透：2026 新规 + 奖池 ≥8 亿三至七等奖升级档
      if (G.newRuleDate) {
        var isNewRule = String(draw[1]) >= G.newRuleDate;
        ctx.isNewRule = isNewRule;
        ctx.upgraded = isNewRule && prePool != null && prePool >= G.upgradePool;
        ctx.nextUpgraded = afterPool != null && afterPool >= G.upgradePool;
      }
      // 双色球：特别规定期间的福运奖，是否执行以当期开奖公告是否列出「福运奖」为准
      if (G.fuyun) {
        var F = G.fuyun;
        var prizes = Array.isArray(draw[6]) ? draw[6] : [];
        var fuyun = prizes.some(function (p) { return String(p[0]).indexOf(F.name) >= 0; });
        var poolKnown = afterPool != null;
        ctx.prizes = prizes;
        ctx.fuyun = fuyun;
        ctx.nextFuyun = poolKnown && (fuyun ? afterPool >= F.stop : afterPool >= F.start);
        ctx.fuyunReason = !poolKnown
          ? '开奖后奖池数据缺失，暂不判断福运奖状态'
          : fuyun
            ? (afterPool >= F.stop ? '本期已执行，开奖后奖池仍≥3亿元，下一期继续执行' : '本期已执行，但开奖后奖池<3亿元，下一期停止')
            : (afterPool >= F.start ? '开奖后奖池≥15亿元，下一期启动' : '开奖后奖池<15亿元，下一期不启动');
      }
      return ctx;
    }

    function buildLatestContext(rows, meta) {
      return buildDrawContext(rows, 0, meta);
    }

    // ---------- 可复现随机数（回测/模拟选号需要稳定的结果） ----------
    // mulberry32：32 位种子 → [0,1) 均匀随机，速度快、周期足够统计使用
    function mulberry32(seed) {
      var a = (seed >>> 0) || 1;
      return function () {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        var t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }

    // 无放回均匀抽样（rng 省略时用 Math.random）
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

    // 无放回加权抽样：weights 可为 {num: w} 或 function(num) → w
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

    // 组合数 C(n,k)
    function comb(n, k) {
      if (k < 0 || k > n || n < 0) return 0;
      var r = 1;
      for (var i = 0; i < k; i++) r = r * (n - i) / (i + 1);
      return Math.round(r);
    }

    // ---------- 数据行 ----------
    // 紧凑行：[期号, 开奖日期, 前区/红球[], 后区/蓝球[], 奖池(开奖后滚存), 销量, 开奖公告[[奖级,注数,单注奖金],...]]

    // 大乐透官网接口单条记录 → 紧凑行
    function toRow(it) {
      if (!it || !it.lotteryDrawResult) throw new Error('官网记录缺少开奖号码字段');
      var nums = String(it.lotteryDrawResult).trim().split(/\s+/).filter(Boolean).map(Number);
      if (nums.length !== FRONT_PICK + BACK_PICK) {
        throw new Error('期号 ' + it.lotteryDrawNum + ' 开奖号码异常：' + it.lotteryDrawResult);
      }
      if (nums.some(function (n) { return !Number.isInteger(n); })) {
        throw new Error('期号 ' + it.lotteryDrawNum + ' 开奖号码非整数：' + it.lotteryDrawResult);
      }
      var pool = parseOptionalNumber(it.poolBalanceAfterdraw);
      var sales = parseOptionalNumber(it.totalSaleAmount);
      // 官网对「无人中奖」的奖级返回占位符（-1 / "---"），统一归一为 0
      var toNum = function (v) {
        var n = Number(String(v == null ? '' : v).replace(/,/g, ''));
        return Number.isFinite(n) && n > 0 ? n : 0;
      };
      var prizes = (it.prizeLevelList || []).map(function (p) {
        return [String(p.prizeLevel || ''), toNum(p.stakeCount), toNum(p.stakeAmountFormat) || toNum(p.stakeAmount)];
      }).filter(function (p) { return p[0]; });
      return [String(it.lotteryDrawNum), String(it.lotteryDrawTime), nums.slice(0, FRONT_PICK), nums.slice(FRONT_PICK), pool, sales, prizes];
    }

    // 全量校验：期号唯一、号码范围合法且升序、日期格式、奖池/销量/公告结构。
    // 写入数据文件之前必须通过，避免坏数据破坏页面。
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
        if (!issueRe.test(issue)) throw new Error('期号格式异常：' + r[0]);
        if (seen[issue]) throw new Error('期号重复：' + issue);
        seen[issue] = true;
        if (!/^\d{4}-\d{2}-\d{2}/.test(String(r[1]))) throw new Error('开奖日期格式异常：' + issue + ' → ' + r[1]);
        if (!Array.isArray(r[2]) || r[2].length !== FRONT_PICK) throw new Error(G.front.label + '异常：' + issue);
        if (!Array.isArray(r[3]) || r[3].length !== BACK_PICK) throw new Error(G.back.label + '异常：' + issue);
        var i, n;
        for (i = 0; i < FRONT_PICK; i++) {
          n = Number(r[2][i]);
          if (!Number.isInteger(n) || n < 1 || n > FRONT_MAX || (i > 0 && n <= Number(r[2][i - 1]))) throw new Error(G.front.label + '异常：' + issue);
        }
        for (i = 0; i < BACK_PICK; i++) {
          n = Number(r[3][i]);
          if (!Number.isInteger(n) || n < 1 || n > BACK_MAX || (i > 0 && n <= Number(r[3][i - 1]))) throw new Error(G.back.label + '异常：' + issue);
        }
        if (r[4] != null && (!Number.isFinite(Number(r[4])) || Number(r[4]) < 0)) throw new Error('奖池异常：' + issue);
        if (r[5] != null && (!Number.isFinite(Number(r[5])) || Number(r[5]) < 0)) throw new Error('销量异常：' + issue);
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
      // 期号须严格降序（最新在前）：统计、分页与增量更新都依赖这一前提
      for (var q = 1; q < rows.length; q++) {
        if (String(rows[q][0]) >= String(rows[q - 1][0])) {
          throw new Error('期号未按降序排列：' + rows[q - 1][0] + ' → ' + rows[q][0]);
        }
      }
      return true;
    }

    // 本地快照与在线期号集合做差集：
    //   missing = 在线有、本地无（本地缺期）；extra = 本地有、在线无（本地多出 / 在线源未列出）
    function diffIssueSets(localRows, onlineIssues) {
      var localSet = Object.create(null), onlineSet = Object.create(null);
      (localRows || []).forEach(function (r) { if (r && r[0] != null) localSet[String(r[0])] = true; });
      (onlineIssues || []).forEach(function (k) { if (k != null) onlineSet[String(k)] = true; });
      var missing = Object.keys(onlineSet).filter(function (k) { return !localSet[k]; }).sort();
      var extra = Object.keys(localSet).filter(function (k) { return !onlineSet[k]; }).sort();
      return { missing: missing, extra: extra };
    }

    // 本地数据质量报告：不阻断页面，只把结构 / 号码 / 连续性 / 缺失值 / 公告问题汇总给数据诊所。
    function analyzeDataQuality(rows, opts) {
      opts = opts || {};
      var issues = [];
      var report = {
        ok: false,
        counts: { total: 0, missingPool: 0, missingSales: 0, missingAnnouncement: 0, duplicateIssues: 0, invalidRows: 0 },
        checks: {
          structure: { ok: false, issues: [] },
          numbers: { ok: false, issues: [] },
          continuity: { ok: false, issues: [] },
          source: { ok: true, status: '本地快照未携带多源比对结果' },
          prizes: { ok: false, issues: [] },
          rules: { ok: true, ruleVersion: G.id + '-' + (G.newRuleDate || 'legacy') }
        },
        issues: issues
      };
      function push(level, code, message, issue) {
        var item = { level: level, code: code, message: message };
        if (issue) item.issue = issue;
        issues.push(item);
        var check = report.checks[code] || report.checks.structure;
        check.issues.push(item);
      }
      if (!Array.isArray(rows)) {
        push('error', 'structure', '数据不是数组');
        return report;
      }
      var seen = Object.create(null);
      var counts = report.counts;
      counts.total = rows.length;
      for (var idx = 0; idx < rows.length; idx++) {
        var r = rows[idx];
        var issue = String(r && r[0] == null ? '' : r[0]);
        if (!Array.isArray(r) || r.length < 4) {
          counts.invalidRows++;
          push('error', 'structure', '第 ' + (idx + 1) + ' 行格式异常', issue);
          continue;
        }
        if (!issueRe.test(issue)) push('error', 'structure', '期号格式异常：' + issue, issue);
        if (seen[issue]) {
          counts.duplicateIssues++;
          push('error', 'structure', '期号重复：' + issue, issue);
        }
        seen[issue] = true;
        if (!/^\d{4}-\d{2}-\d{2}/.test(String(r[1]))) push('error', 'structure', '开奖日期格式异常：' + issue, issue);
        if (!Array.isArray(r[2]) || r[2].length !== FRONT_PICK) push('error', 'numbers', G.front.label + '号码个数异常：' + issue, issue);
        if (!Array.isArray(r[3]) || r[3].length !== BACK_PICK) push('error', 'numbers', G.back.label + '号码个数异常：' + issue, issue);
        var i, n;
        for (i = 0; Array.isArray(r[2]) && i < FRONT_PICK; i++) {
          n = Number(r[2][i]);
          if (!Number.isInteger(n) || n < 1 || n > FRONT_MAX || (i > 0 && n <= Number(r[2][i - 1]))) push('error', 'numbers', G.front.label + '号码异常：' + issue, issue);
        }
        for (i = 0; Array.isArray(r[3]) && i < BACK_PICK; i++) {
          n = Number(r[3][i]);
          if (!Number.isInteger(n) || n < 1 || n > BACK_MAX || (i > 0 && n <= Number(r[3][i - 1]))) push('error', 'numbers', G.back.label + '号码异常：' + issue, issue);
        }
        if (r[4] == null) counts.missingPool++;
        else if (!Number.isFinite(Number(r[4])) || Number(r[4]) < 0) push('error', 'prizes', '奖池异常：' + issue, issue);
        if (r[5] == null) counts.missingSales++;
        else if (!Number.isFinite(Number(r[5])) || Number(r[5]) < 0) push('error', 'prizes', '销量异常：' + issue, issue);
        if (!Array.isArray(r[6]) || r[6].length === 0) counts.missingAnnouncement++;
        else {
          for (var p = 0; p < r[6].length; p++) {
            var row = r[6][p];
            if (!Array.isArray(row) || row.length < 3) { push('error', 'prizes', '公告条目异常：' + issue, issue); continue; }
            if (typeof row[0] !== 'string' || !row[0]) push('error', 'prizes', '公告奖级异常：' + issue, issue);
            if (!Number.isInteger(Number(row[1])) || Number(row[1]) < 0) push('error', 'prizes', '公告注数异常：' + issue, issue);
            if (!Number.isFinite(Number(row[2])) || Number(row[2]) < 0) push('error', 'prizes', '公告奖金异常：' + issue, issue);
          }
        }
      }
      // 期号 = 年份前缀 + 3 位年内序号。跨年时序号回到 001 属正常重置；
      // 只有同一年内序号不连续（缺号）才判定为跳号，避免把年度换号误报成跳号。
      function parseIssue(issue) {
        var s = String(issue == null ? '' : issue);
        if (!issueRe.test(s)) return null;
        return { year: parseInt(s.slice(0, s.length - 3), 10), seq: parseInt(s.slice(-3), 10), raw: s };
      }
      for (var g = 1; g < rows.length; g++) {
        var p = parseIssue(rows[g - 1] && rows[g - 1][0]); // 较新一期
        var c = parseIssue(rows[g] && rows[g][0]);         // 较旧一期
        if (!p || !c) continue; // 格式异常已在结构校验中上报
        if (c.year === p.year) {
          if (p.seq <= c.seq) {
            push('warning', 'continuity', '期号顺序异常：' + c.raw + ' → ' + p.raw);
          } else if (p.seq - c.seq > 1) {
            push('warning', 'continuity', '年内跳号：' + c.raw + ' → ' + p.raw + '（缺 ' + (p.seq - c.seq - 1) + ' 期）');
          }
        } else if (c.year > p.year) {
          // 较旧一期的年份反而更大，属排列或数据异常
          push('warning', 'continuity', '期号顺序异常：' + c.raw + ' → ' + p.raw);
        }
        // c.year < p.year 为跨年正常重置；本地快照无法核对上一年是否完整，不报跳号
      }
      report.checks.structure.ok = !issues.some(function (x) { return x.code === 'structure'; });
      report.checks.numbers.ok = !issues.some(function (x) { return x.code === 'numbers'; });
      report.checks.continuity.ok = !issues.some(function (x) { return x.code === 'continuity' && x.level === 'error'; });
      report.checks.prizes.ok = !issues.some(function (x) { return x.code === 'prizes'; });
      report.ok = !issues.some(function (x) { return x.level === 'error'; });
      return report;
    }

    // 新数据（最新在前）+ 旧数据合并去重，按期号降序
    function mergeRows(newRows, oldRows) {
      var seen = Object.create(null), clean = [];
      oldRows.forEach(function (r) { seen[String(r[0])] = true; });
      // 先对 newRows 内部去重（官网偶发重复返回同一条记录），否则 assertRows 会因期号重复而拒绝写入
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

    // 生成数据文件内容（update.js 与 server.js 共用，保证两处输出完全一致）
    function dataFileContent(rows, meta) {
      meta = meta || {};
      var latest = rows[0] || [];
      var metaObj = {
        version: DF.metaVersion,
        schemaVersion: DF.metaVersion,
        ruleVersion: G.id + '-' + (G.newRuleDate || 'legacy'),
        generatedAt: meta.generatedAt || new Date().toISOString(),
        source: meta.source || DF.defaultSource,
        sourceName: meta.sourceName || DF.defaultSourceName,
        sourceInfo: { primary: meta.source || DF.defaultSource, verified: meta.verified !== false },
        count: rows.length,
        latest: String(latest[0] || ''),
        latestDate: String(latest[1] || '')
      };
      if (DF.hasDetailFrom) metaObj.detailFrom = meta.detailFrom || null;
      return [
        '// ' + DF.title + '（自动生成，请勿手动编辑）',
        '// 数据来源：' + metaObj.sourceName + '；' + DF.formatNote,
        '// ' + DF.rowNote,
        '// 最新一期：第 ' + latest[0] + ' 期（' + latest[1] + '），共 ' + rows.length + ' 期',
        'var ' + DF.rowsVar + ' = ' + JSON.stringify(rows) + ';',
        'var ' + DF.metaVar + ' = ' + JSON.stringify(metaObj) + ';',
        ''
      ].join('\n');
    }

    // 从数据文件文本中取出 META（旧文件没有该变量时返回 null）
    function parseDataMetaText(content) {
      var m = String(content).match(new RegExp('var ' + DF.metaVar + ' = (\\{[\\s\\S]*?\\});'));
      if (!m) return null;
      try { return JSON.parse(m[1]); } catch (e) { return null; }
    }

    // 从数据文件文本中取出号码数组（括号匹配定位，不依赖分号/换行）
    function parseDataFileText(content) {
      var marker = 'var ' + DF.rowsVar + ' = ';
      var start = String(content).indexOf(marker);
      if (start < 0) throw new Error(DF.name + ' 中未找到 ' + DF.rowsVar + ' 标记');
      var arrStart = start + marker.length;
      var depth = 0, arrEnd = -1;
      for (var i = arrStart; i < content.length; i++) {
        var ch = content[i];
        if (ch === '[') depth++;
        else if (ch === ']') { depth--; if (depth === 0) { arrEnd = i; break; } }
      }
      if (arrEnd < 0) throw new Error(DF.name + ' 数据块不完整');
      var parsed = JSON.parse(content.slice(arrStart, arrEnd + 1));
      if (!Array.isArray(parsed)) throw new Error(DF.name + ' 数据块不是数组');
      return parsed;
    }

    // ---------- 输入解析 ----------
    // 解析用户输入的号码串（空格 / 逗号 / 顿号分隔）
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
      return '\ufeff' + lines.join('\r\n');   // BOM：Excel 正确识别 UTF-8
    }

    // ---------- SHA-256（数据指纹用：零依赖，浏览器 / Node 通用） ----------
    function utf8Bytes(str) {
      var out = [];
      for (var i = 0; i < str.length; i++) {
        var c = str.charCodeAt(i);
        if (c < 0x80) out.push(c);
        else if (c < 0x800) { out.push(0xc0 | (c >> 6), 0x80 | (c & 63)); }
        else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
          var c2 = str.charCodeAt(++i);
          var cp = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00);
          out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
        } else { out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63)); }
      }
      return out;
    }
    var SHA_K = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ];
    // 返回 64 位小写十六进制 SHA-256；输入按 UTF-8 字节计算
    function sha256Hex(str) {
      var bytes = utf8Bytes(String(str == null ? '' : str));
      var bitLen = bytes.length * 8;
      bytes.push(0x80);
      while (bytes.length % 64 !== 56) bytes.push(0);
      var hi = Math.floor(bitLen / 4294967296), lo = bitLen >>> 0;
      bytes.push((hi >>> 24) & 255, (hi >>> 16) & 255, (hi >>> 8) & 255, hi & 255,
        (lo >>> 24) & 255, (lo >>> 16) & 255, (lo >>> 8) & 255, lo & 255);

      var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
      var w = [], off, i, j;
      for (i = 0; i < 64; i++) w.push(0);
      function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }
      for (off = 0; off < bytes.length; off += 64) {
        for (i = 0; i < 16; i++) {
          j = off + i * 4;
          w[i] = (bytes[j] << 24) | (bytes[j + 1] << 16) | (bytes[j + 2] << 8) | bytes[j + 3];
        }
        for (i = 16; i < 64; i++) {
          var x1 = w[i - 15], x2 = w[i - 2];
          var s0 = rotr(x1, 7) ^ rotr(x1, 18) ^ (x1 >>> 3);
          var s1 = rotr(x2, 17) ^ rotr(x2, 19) ^ (x2 >>> 10);
          w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
        }
        var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
        for (i = 0; i < 64; i++) {
          var S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
          var ch = (e & f) ^ (~e & g);
          var t1 = (h + S1 + ch + SHA_K[i] + w[i]) | 0;
          var S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
          var maj = (a & b) ^ (a & c) ^ (b & c);
          var t2 = (S0 + maj) | 0;
          h = g; g = f; f = e; e = (d + t1) | 0;
          d = c; c = b; b = a; a = (t1 + t2) | 0;
        }
        H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
        H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
      }
      var out = '';
      for (j = 0; j < 8; j++) out += ('00000000' + (H[j] >>> 0).toString(16)).slice(-8);
      return out;
    }

    var api = {
      GAME: G,
      FRONT_MAX: FRONT_MAX, BACK_MAX: BACK_MAX,
      FRONT_PICK: FRONT_PICK, BACK_PICK: BACK_PICK,
      FRONT_MAX_PICK: FRONT_MAX_PICK, BACK_MAX_PICK: BACK_MAX_PICK,
      DRAW_WEEKDAYS: DRAW_WEEKDAYS, WEEKDAYS: WEEKDAYS,
      DRAW_HOUR: DRAW_HOUR, DRAW_MINUTE: DRAW_MINUTE,
      PRIZE_PREFIX: PREFIX, PRIZE_BASE: BASE,
      PRIZE_NAME: NAME, PRIZE_COND: COND,
      prizeLevelByHit: prizeLevelByHit, prizeFixedMoney: prizeFixedMoney,
      pad2: pad2, esc: esc,
      isMissingValue: isMissingValue, parseOptionalNumber: parseOptionalNumber, optionalMoneyText: optionalMoneyText,
      fmtPct: fmtPct, fmtYi: fmtYi, fmtMoney: fmtMoney, fmtNum: fmtNum,
      fmtDate: fmtDate, weekdayName: weekdayName,
      isDrawDay: isDrawDay, nextDrawInfo: nextDrawInfo, prevDrawInfo: prevDrawInfo,
      mulberry32: mulberry32, sampleUniform: sampleUniform, sampleWeighted: sampleWeighted, comb: comb,
      sha256Hex: sha256Hex,
      buildDrawContext: buildDrawContext, buildLatestContext: buildLatestContext,
      assertRows: assertRows, analyzeDataQuality: analyzeDataQuality, diffIssueSets: diffIssueSets, mergeRows: mergeRows,
      dataFileContent: dataFileContent, parseDataFileText: parseDataFileText, parseDataMetaText: parseDataMetaText,
      parseNumsInput: parseNumsInput, buildCsv: buildCsv
    };
    // 彩种专属导出：保持旧 API（大乐透有 PRIZE_UP / EIGHT_YI / NEW_RULE_DATE / toRow，双色球有 FUYUN）
    if (G.newRuleDate) { api.NEW_RULE_DATE = G.newRuleDate; api.EIGHT_YI = G.upgradePool; }
    if (G.prize.up) api.PRIZE_UP = G.prize.up;
    if (G.fuyun) api.FUYUN = G.fuyun;
    if (DF.sportteryToRow) api.toRow = toRow;
    return api;
  }

  return { create: create };
});