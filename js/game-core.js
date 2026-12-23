/*
 * GameCore — 由 Shared（= GameShared.create(GameRules.XXX)）生成的统计 / 预测 / 回测引擎
 *
 * 大乐透与双色球共用这一份实现：所有彩种差异（号码范围、单注个数、和值分区、
 * 预测策略参数、奖金统计口径）都来自 Shared.GAME，不再各写一份 700 多行的 core。
 * js/dlt-core.js 与 js/ssq-core.js 只是绑定各自 Shared 的薄包装。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GameCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function create(Shared) {
    var GAME = Shared.GAME;
    var FRONT_MAX = Shared.FRONT_MAX, BACK_MAX = Shared.BACK_MAX;
    var FRONT_PICK = Shared.FRONT_PICK, BACK_PICK = Shared.BACK_PICK;
    var FMAX = FRONT_MAX + 1, BMAX = BACK_MAX + 1;

    // 分区与大小分界：三区均分、大小以中位数为界（大乐透 12/24/18，双色球 11/22/17）
    var ZONE1_END = Math.ceil(FRONT_MAX / 3);
    var ZONE2_END = ZONE1_END * 2;
    var BIG_START = Math.floor(FRONT_MAX / 2) + 1;
    // 前区和值理论上下界：最小 1+2+…+pick，最大为最大的 pick 个号码之和
    var MIN_SUM = 0, MAX_SUM = 0;
    for (var _s = 1; _s <= FRONT_PICK; _s++) {
      MIN_SUM += _s;
      MAX_SUM += FRONT_MAX - FRONT_PICK + _s;
    }

    // ---------- 小工具 ----------
    function sum(arr) { var s = 0; for (var i = 0; i < arr.length; i++) s += arr[i]; return s; }
    function mean(arr) { return arr.length ? sum(arr) / arr.length : 0; }
    function median(arr) {
      if (!arr.length) return 0;
      var s = arr.slice().sort(function (a, b) { return a - b; });
      var mid = Math.floor(s.length / 2);
      return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
    }
    function maxOf(arr) { return arr.length ? Math.max.apply(null, arr) : 0; }
    function minOf(arr) { return arr.length ? Math.min.apply(null, arr) : 0; }
    function stdDev(arr) {
      if (arr.length < 2) return 0;
      var m = mean(arr), s = 0;
      for (var i = 0; i < arr.length; i++) s += (arr[i] - m) * (arr[i] - m);
      return Math.sqrt(s / (arr.length - 1));
    }

    // ---------- 严谨统计检验（纯函数、固定算法，不解释为中奖预测） ----------
    function erf(x) {
      var sign = x < 0 ? -1 : 1, ax = Math.abs(x), t = 1 / (1 + 0.3275911 * ax);
      var y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
      return sign * y;
    }
    function normalCdf(x) { return 0.5 * (1 + erf(x / Math.SQRT2)); }
    function twoSidedP(z) {
      if (!Number.isFinite(z)) return 1;
      return Math.min(1, Math.max(0, 2 * (1 - normalCdf(Math.abs(z)))));
    }
    function wilsonInterval(k, n, z) {
      if (n <= 0) return { lo: 0, hi: 0, center: 0 };
      z = z == null ? 1.96 : z;
      var p = k / n, zz = z * z, denom = 1 + zz / n;
      var center = (p + zz / (2 * n)) / denom;
      var half = z * Math.sqrt(Math.max(0, p * (1 - p) / n + zz / (4 * n * n))) / denom;
      return { lo: Math.min(1, Math.max(0, center - half)), hi: Math.min(1, Math.max(0, center + half)), center: center };
    }
    // 对数伽马函数（Lanczos 近似，Numerical Recipes 系数）——必须与 gammaincc 的正则化配套
    function gammln(x) {
      var cof = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
      var y = x, tmp = x + 5.5;
      tmp -= (x + 0.5) * Math.log(tmp);
      var ser = 1.000000000190015;
      for (var j = 0; j < cof.length; j++) { y += 1; ser += cof[j] / y; }
      return -tmp + Math.log(2.5066282746310005 * ser / x);
    }
    function gammaincc(a, x) {
      if (x <= 0) return 1;
      var gln = gammln(a);
      if (x < a + 1) {
        var ap = a, sum = 1 / a, del = sum;
        for (var n = 1; n <= 100; n++) {
          ap++; del *= x / ap; sum += del;
          if (Math.abs(del) < Math.abs(sum) * 1e-12) break;
        }
        var gser = sum * Math.exp(-x + a * Math.log(x) - gln);
        return Math.max(0, Math.min(1, 1 - gser));
      }
      var b = x + 1 - a, c = 1 / 1e-30, d = 1 / b, h = d;
      for (var i = 1; i <= 100; i++) {
        var an = -i * (i - a);
        b += 2;
        d = an * d + b; if (Math.abs(d) < 1e-30) d = 1e-30;
        c = b + an / c; if (Math.abs(c) < 1e-30) c = 1e-30;
        d = 1 / d; var del = d * c; h *= del;
        if (Math.abs(del - 1) < 3e-7) break;
      }
      return Math.max(0, Math.min(1, Math.exp(-x + a * Math.log(x) - gln) * h));
    }
    function chiSquareP(stat, df) {
      if (!(df > 0) || !Number.isFinite(stat) || stat <= 0) return 1;
      return gammaincc(df / 2, stat / 2);
    }
    function bonferroniP(rawP, tests) {
      var raw = Number.isFinite(rawP) ? Math.min(1, Math.max(0, rawP)) : 1;
      var count = Math.max(1, Number(tests) || 1);
      return Math.min(1, raw * count);
    }
    function round2(x) { return Math.round(x * 100) / 100; }
    function round4(x) { return Math.round(x * 10000) / 10000; }

    function frequencyStat(count, n, pick, maxNum, tests) {
      var p = pick / maxNum, expected = n * p, ci = wilsonInterval(count, n);
      var sd = Math.sqrt(p * (1 - p) / n);
      var z = sd > 0 ? ((count / n) - p) / sd : 0;
      var rawP = twoSidedP(z), adjustedP = bonferroniP(rawP, tests);
      return {
        observed: count, expected: +expected.toFixed(2),
        rate: count / n, expectedRate: p,
        ciLow: ci.lo, ciHigh: ci.hi,
        z: round2(z), p: round4(rawP), adjustedP: round4(adjustedP),
        significant: adjustedP < 0.05
      };
    }
    function uniformityTest(freq, n, pick, maxNum) {
      var expected = n * pick / maxNum, stat = 0;
      for (var i = 1; i <= maxNum; i++) stat += Math.pow(freq[i] - expected, 2) / expected;
      var df = maxNum - 1, p = chiSquareP(stat, df);
      return { expected: +expected.toFixed(2), statistic: +stat.toFixed(2), df: df, pValue: round4(p), tests: maxNum };
    }
    function pairStat(count, n, maxNum, pick, tests) {
      var p = pick * (pick - 1) / (maxNum * (maxNum - 1)), expected = n * p;
      var ci = wilsonInterval(count, n), sd = Math.sqrt(p * (1 - p) / n);
      var z = sd > 0 ? ((count / n) - p) / sd : 0;
      var rawP = twoSidedP(z), adjustedP = bonferroniP(rawP, tests);
      return {
        observed: count, expected: +expected.toFixed(2),
        rate: count / n, expectedRate: p,
        ciLow: ci.lo, ciHigh: ci.hi,
        z: round2(z), p: round4(rawP), adjustedP: round4(adjustedP),
        significant: adjustedP < 0.05
      };
    }

    // 滑动平均：前 w-1 项为 null（窗口未满，避免用不足窗口的数据误导趋势）
    function movingAvg(arr, w) {
      var out = new Array(arr.length).fill(null);
      var acc = 0;
      for (var i = 0; i < arr.length; i++) {
        acc += arr[i];
        if (i >= w) acc -= arr[i - w];
        if (i >= w - 1) out[i] = +(acc / w).toFixed(2);
      }
      return out;
    }
    // 计数分布：数组 → {值: 次数}
    function distCounts(arr) {
      var o = {};
      for (var i = 0; i < arr.length; i++) o[arr[i]] = (o[arr[i]] || 0) + 1;
      return o;
    }
    function topFromMap(map, k) {
      var arr = Object.keys(map).map(function (key) { return { key: key, count: map[key] }; });
      arr.sort(function (a, b) { return b.count - a.count || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0); });
      return arr.slice(0, k);
    }

    // 遗漏分析：当前遗漏（从最新往回数）、平均遗漏、最大遗漏
    function omissionFor(raw, maxNum, freqArr, zoneIdx) {
      var n = raw.length;
      var chrono = raw.slice().reverse();
      var cur = new Array(maxNum + 1).fill(n);
      var gaps = [], firstSeen = new Array(maxNum + 1).fill(null), prevPos = new Array(maxNum + 1).fill(-1);
      for (var q = 0; q <= maxNum; q++) gaps.push([]);
      var i, j, v;
      for (i = 0; i < n; i++) {
        var nums = raw[i][zoneIdx];
        for (j = 0; j < nums.length; j++) { v = nums[j]; if (cur[v] === n) cur[v] = i; }
      }
      for (i = 0; i < n; i++) {
        var nums2 = chrono[i][zoneIdx];
        for (j = 0; j < nums2.length; j++) {
          v = nums2[j];
          if (firstSeen[v] === null) firstSeen[v] = i;
          if (prevPos[v] !== -1) gaps[v].push(i - prevPos[v] - 1);
          prevPos[v] = i;
        }
      }
      var out = [];
      for (var num = 1; num <= maxNum; num++) {
        var g = gaps[num];
        var avg = g.length ? mean(g) : (firstSeen[num] === null ? 0 : n - 1 - firstSeen[num]);
        out.push({
          num: num,
          count: freqArr[num],
          freq: +(freqArr[num] / n * 100).toFixed(2),
          curOmit: cur[num] === n ? n : cur[num],
          avgOmit: +avg.toFixed(1),
          maxOmit: maxOf(g),
          // 遗漏标准差：衡量该号码遗漏的「规律性」，越小越规律
          omitStd: +stdDev(g).toFixed(1),
          // 回补压力：当前遗漏 / 平均遗漏，>1 表示比平时更久没出
          pressure: avg > 0 ? +(cur[num] / avg).toFixed(2) : (cur[num] > 0 ? 9.99 : 0)
        });
      }
      return out;
    }

    // ---------- 和值理论分布（组合数学精确值，用于和实际开奖对比） ----------
    // 前区从 1–FRONT_MAX 中任取 FRONT_PICK 个不重复号码，和值的精确概率分布由动态规划计数得出。
    var SUM_BANDS = GAME.sumBands;
    var sumTheoryCache = null;
    function sumTheoretical() {
      if (sumTheoryCache) return sumTheoryCache;
      var dp = [], k, s, n;
      for (k = 0; k <= FRONT_PICK; k++) dp.push(new Array(MAX_SUM + 1).fill(0));
      dp[0][0] = 1;
      for (n = 1; n <= FRONT_MAX; n++) {
        for (k = FRONT_PICK; k >= 1; k--) {
          for (s = MAX_SUM; s >= n; s--) dp[k][s] += dp[k - 1][s - n];
        }
      }
      var ways = dp[FRONT_PICK];
      var total = 0;
      for (s = 0; s <= MAX_SUM; s++) total += ways[s];
      var bandProbs = SUM_BANDS.map(function (b) {
        var c = 0;
        for (s = b[0]; s <= b[1]; s++) c += ways[s];
        return c / total;
      });
      sumTheoryCache = { ways: ways, total: total, bandProbs: bandProbs, bands: SUM_BANDS };
      return sumTheoryCache;
    }

    // ---------- 主入口 ----------
    function computeAll(raw, opts) {
      opts = opts || {};
      if (!Array.isArray(raw) || !raw.length) throw new Error('数据为空，无法统计');
      var n = raw.length;
      var chrono = raw.slice().reverse();          // 从旧到新
      var i, j, k, v;

      var freqFront = new Array(FMAX).fill(0);
      var freqBack = new Array(BMAX).fill(0);
      var sums = [], oddCounts = [], bigCounts = [], zoneCounts = [], consecInfo = [];
      var spans = [], heads = [], tails = [];
      var backSums = [], backSpans = [];
      var repeatCounts = [], neighborCounts = [], tailGroupCounts = [];
      var repeatSeries = [], neighborSeries = [];
      var acValues = [], mod3Patterns = [];
      var frontPairFreq = {}, frontTripleFreq = {}, backPairFreq = {};
      var coMatrix = [];
      for (i = 0; i <= FRONT_MAX; i++) coMatrix.push(new Array(FMAX).fill(0));
      var tailOccFront = new Array(10).fill(0), tailOccBack = new Array(10).fill(0);
      var headFreq = new Array(FMAX).fill(0), tailFreq = new Array(FMAX).fill(0);

      for (i = 0; i < n; i++) {
        var d = chrono[i], f = d[2], b = d[3];
        var s = 0, odd = 0, big = 0, z1 = 0, z2 = 0, z3 = 0;
        var tailsSeen = {}, distinctTails = 0;
        var fl = f.length;
        for (j = 0; j < fl; j++) {
          v = f[j];
          freqFront[v]++;
          s += v;
          if (v % 2 === 1) odd++;
          if (v >= BIG_START) big++;
          if (v <= ZONE1_END) z1++; else if (v <= ZONE2_END) z2++; else z3++;
          var tl = v % 10;
          tailOccFront[tl]++;
          if (!tailsSeen[tl]) { tailsSeen[tl] = 1; distinctTails++; }
        }
        for (j = 0; j < b.length; j++) { freqBack[b[j]]++; tailOccBack[b[j] % 10]++; }

        sums.push(s);
        oddCounts.push(odd);
        bigCounts.push(big);
        zoneCounts.push([z1, z2, z3]);
        spans.push(f[fl - 1] - f[0]);
        heads.push(f[0]);
        tails.push(f[fl - 1]);
        headFreq[f[0]]++;
        tailFreq[f[fl - 1]]++;
        backSums.push(sum(b));
        backSpans.push(b.length > 1 ? b[b.length - 1] - b[0] : 0);
        tailGroupCounts.push(fl - distinctTails);   // 同尾号个数（号码个数 - 不同尾数个数）

        // 012 路（除 3 余数）分布
        var r0 = 0, r1 = 0, r2 = 0;
        for (j = 0; j < fl; j++) { var m = f[j] % 3; if (m === 0) r0++; else if (m === 1) r1++; else r2++; }
        mod3Patterns.push(r0 + ':' + r1 + ':' + r2);

        // AC 值 = 两两差值中不同值的个数 - (号码个数 - 1)
        var diffSet = {};
        for (j = 0; j < fl; j++) for (k = j + 1; k < fl; k++) diffSet[f[k] - f[j]] = 1;
        acValues.push(Object.keys(diffSet).length - (fl - 1));

        // 连号（相邻号码差 1）
        var groups = 0, inRun = false, runLen = 0, maxRun = 0;
        for (j = 1; j < fl; j++) {
          if (f[j] - f[j - 1] === 1) {
            runLen++;
            if (!inRun) { groups++; inRun = true; }
          } else { inRun = false; runLen = 0; }
          if (runLen + 1 > maxRun) maxRun = runLen + 1;
        }
        if (fl) maxRun = Math.max(maxRun, 1);
        consecInfo.push({ has: groups > 0, groups: groups, maxRun: maxRun });

        // 重号（与上一期前区/红球重复个数）与邻号（上一期号码 ±1）
        if (i > 0) {
          var pf = chrono[i - 1][2];
          var rep = 0, nb = 0;
          for (j = 0; j < fl; j++) {
            if (pf.indexOf(f[j]) >= 0) { rep++; continue; }
            for (k = 0; k < pf.length; k++) {
              if (Math.abs(f[j] - pf[k]) === 1) { nb++; break; }
            }
          }
          repeatCounts.push(rep);
          neighborCounts.push(nb);
          repeatSeries.push(rep);
          neighborSeries.push(nb);
        } else {
          repeatSeries.push(null);
          neighborSeries.push(null);
        }

        // 组合频次 + 共现矩阵
        var bpKey = b.join(',');
        backPairFreq[bpKey] = (backPairFreq[bpKey] || 0) + 1;
        for (j = 0; j < fl; j++) {
          for (k = j + 1; k < fl; k++) {
            var a1 = f[j], a2 = f[k];
            var pk = a1 < a2 ? a1 + ',' + a2 : a2 + ',' + a1;
            frontPairFreq[pk] = (frontPairFreq[pk] || 0) + 1;
            coMatrix[a1][a2]++; coMatrix[a2][a1]++;
          }
        }
        for (j = 0; j < fl; j++) {
          for (k = j + 1; k < fl; k++) {
            for (var l = k + 1; l < fl; l++) {
              var t = [f[j], f[k], f[l]].sort(function (a, b2) { return a - b2; });
              var tk = t.join(',');
              frontTripleFreq[tk] = (frontTripleFreq[tk] || 0) + 1;
            }
          }
        }
      }

      var frontOmit = omissionFor(raw, FRONT_MAX, freqFront, 2);
      var backOmit = omissionFor(raw, BACK_MAX, freqBack, 3);

      // ---------- 和值 ----------
      var sumStats = {
        min: minOf(sums), max: maxOf(sums),
        avg: +mean(sums).toFixed(1), median: +median(sums).toFixed(1),
        std: +stdDev(sums).toFixed(1)
      };
      var sumHist = distCounts(sums);

      // ---------- 结构分布 ----------
      var oddDist = distCounts(oddCounts);
      var bigDist = distCounts(bigCounts);
      var zoneTotal = [0, 0, 0], zonePatternFreq = {};
      for (i = 0; i < zoneCounts.length; i++) {
        zoneTotal[0] += zoneCounts[i][0]; zoneTotal[1] += zoneCounts[i][1]; zoneTotal[2] += zoneCounts[i][2];
        var zpk = zoneCounts[i].join(':');
        zonePatternFreq[zpk] = (zonePatternFreq[zpk] || 0) + 1;
      }

      // ---------- 连号 ----------
      var consec = { hasCount: 0, groupTotal: 0, groupDist: {}, maxRun: 0, runLenDist: {} };
      for (i = 0; i < consecInfo.length; i++) {
        if (consecInfo[i].has) consec.hasCount++;
        consec.groupTotal += consecInfo[i].groups;
        var gk = consecInfo[i].groups;
        consec.groupDist[gk] = (consec.groupDist[gk] || 0) + 1;
        if (consecInfo[i].maxRun > consec.maxRun) consec.maxRun = consecInfo[i].maxRun;
        var rk = consecInfo[i].maxRun;
        consec.runLenDist[rk] = (consec.runLenDist[rk] || 0) + 1;
      }
      consec.avgGroups = +(consec.groupTotal / n).toFixed(3);
      consec.hasRate = +(consec.hasCount / n * 100).toFixed(2);

      // ---------- 跨度 / 龙头凤尾 ----------
      var spanStats = {
        min: minOf(spans), max: maxOf(spans), avg: +mean(spans).toFixed(1),
        median: median(spans), std: +stdDev(spans).toFixed(1)
      };
      var headTop = [], tailTop = [];
      for (i = 1; i <= FRONT_MAX; i++) {
        if (headFreq[i]) headTop.push({ num: i, count: headFreq[i] });
        if (tailFreq[i]) tailTop.push({ num: i, count: tailFreq[i] });
      }
      headTop.sort(function (a, b) { return b.count - a.count || a.num - b.num; });
      tailTop.sort(function (a, b) { return b.count - a.count || a.num - b.num; });

      // ---------- 后区 ----------
      var backSumStats = {
        min: minOf(backSums), max: maxOf(backSums), avg: +mean(backSums).toFixed(2),
        median: median(backSums), std: +stdDev(backSums).toFixed(2)
      };

      // ---------- 重号 / 邻号 / 同尾 / 012 路 / AC 值 ----------
      function distSummary(arr, maxKey) {
        var dist = distCounts(arr), rows = [];
        var hi = maxKey == null ? maxOf(arr) : maxKey;
        for (var q = 0; q <= hi; q++) rows.push({ k: q, count: dist[q] || 0, rate: +((dist[q] || 0) / n * 100).toFixed(2) });
        return { dist: dist, rows: rows, avg: +mean(arr).toFixed(3), max: maxOf(arr), zeroRate: +((dist[0] || 0) / n * 100).toFixed(2) };
      }
      // 重号/邻号的样本量是 n-1（第一期为最早一期，无上一期）
      var repeat = distSummary(repeatCounts, FRONT_PICK);
      var neighbor = distSummary(neighborCounts, FRONT_PICK);
      var tailGroup = distSummary(tailGroupCounts, FRONT_PICK - 1);
      var acStats = {
        hist: distCounts(acValues), avg: +mean(acValues).toFixed(2),
        min: minOf(acValues), max: maxOf(acValues)
      };
      var mod3Freq = distCounts(mod3Patterns);
      var mod3Top = topFromMap(mod3Freq, 8);

      // ---------- 共现矩阵（前区/红球两两同现次数） ----------
      // 期望值：任一对号码在同一期出现的概率 = C(max-2, pick-2) / C(max, pick)
      var pairExpected = n * Shared.comb(FRONT_MAX - 2, FRONT_PICK - 2) / Shared.comb(FRONT_MAX, FRONT_PICK);
      var coTop = [];
      for (i = 1; i <= FRONT_MAX; i++) {
        for (j = i + 1; j <= FRONT_MAX; j++) {
          if (coMatrix[i][j]) coTop.push({ a: i, b: j, count: coMatrix[i][j] });
        }
      }
      coTop.sort(function (x, y) { return y.count - x.count || x.a - y.a || x.b - y.b; });
      var coMax = coTop.length ? coTop[0].count : 0;

      // ---------- 奖金 / 返奖率（来自开奖公告） ----------
      var prizeStats = computePrizeStats(raw, chrono);

      // ---------- 排序后的频次列表 ----------
      function freqList(maxNum, freqArr) {
        var list = [];
        for (var num = 1; num <= maxNum; num++) list.push({ num: num, count: freqArr[num] });
        return list;
      }
      var frontFreqList = freqList(FRONT_MAX, freqFront).sort(function (a, b) { return b.count - a.count || a.num - b.num; });
      var backFreqList = freqList(BACK_MAX, freqBack).sort(function (a, b) { return b.count - a.count || a.num - b.num; });
      frontFreqList.forEach(function (x) { Object.assign(x, frequencyStat(x.count, n, FRONT_PICK, FRONT_MAX, FRONT_MAX)); });
      backFreqList.forEach(function (x) { Object.assign(x, frequencyStat(x.count, n, BACK_PICK, BACK_MAX, BACK_MAX)); });

      var frontUniformity = uniformityTest(freqFront, n, FRONT_PICK, FRONT_MAX);
      var backUniformity = uniformityTest(freqBack, n, BACK_PICK, BACK_MAX);
      var pairTests = Shared.comb(FRONT_MAX, 2);
      coTop.forEach(function (x) { Object.assign(x, pairStat(x.count, n, FRONT_MAX, FRONT_PICK, pairTests)); });

      return {
        n: n,
        firstDraw: chrono[0],
        lastDraw: raw[0],
        raw: raw,
        chrono: chrono,
        freqFront: freqFront, freqBack: freqBack,
        frontFreq: freqFront, backFreq: freqBack,   // 与页面调用保持一致（frontFreq[n] = 号码 n 出现次数）
        frontFreqList: frontFreqList, backFreqList: backFreqList,
        frontOmit: frontOmit, backOmit: backOmit,
        sums: sums, sumStats: sumStats, sumHist: sumHist,
        sumMA5: movingAvg(sums, 5), sumMA20: movingAvg(sums, 20), sumMA50: movingAvg(sums, 50),
        oddDist: oddDist, bigDist: bigDist,
        zoneTotal: zoneTotal, zonePatternFreq: zonePatternFreq,
        consec: consec,
        spans: spans, spanStats: spanStats, spanHist: distCounts(spans),
        headFreq: headFreq, tailFreq: tailFreq, headTop: headTop, tailTop: tailTop,
        backSums: backSums, backSumStats: backSumStats, backSumHist: distCounts(backSums),
        backSpans: backSpans, backSpanHist: distCounts(backSpans),
        backSumMA20: movingAvg(backSums, 20), backSumMA50: movingAvg(backSums, 50),
        repeat: repeat, neighbor: neighbor, tailGroup: tailGroup,
        repeatSeries: repeatSeries, neighborSeries: neighborSeries,
        tailOccFront: tailOccFront, tailOccBack: tailOccBack,
        acStats: acStats, mod3Top: mod3Top, mod3Freq: mod3Freq,
        coMatrix: coMatrix, coTop: coTop.slice(0, 15), coMax: coMax, pairExpected: +pairExpected.toFixed(2),
        freqTest: { front: frontUniformity, back: backUniformity },
        prizeStats: prizeStats,
        frontPairTop: topFromMap(frontPairFreq, 20),
        frontTripleTop: topFromMap(frontTripleFreq, 20),
        backPairTop: topFromMap(backPairFreq, 15)
      };
    }

    // 开奖公告聚合：各奖级累计注数/金额、一等奖走势、返奖率
    function computePrizeStats(raw, chrono) {
      var n = raw.length;
      var levels = {}, jackpot = [], payout = [], upgraded = 0, basic = 0, newRuleDraws = 0;
      var totalMoney = 0, totalSales = 0;
      var missingPool = 0, missingSales = 0, missingAnnouncement = 0;
      var filter = GAME.prizeStats.nameFilter;
      var trackUpgrade = GAME.prizeStats.upgradeTracking;
      for (var i = 0; i < n; i++) {
        var d = raw[i];
        var prizes = Array.isArray(d[6]) ? d[6] : [];
        var sales = Shared.parseOptionalNumber(d[5]);
        // 该期开奖前奖池 = 上一期开奖后滚存（最早一期用当期值近似）；缺失保留 null，不当成 0
        var pre = i + 1 < n ? Shared.parseOptionalNumber(raw[i + 1][4]) : Shared.parseOptionalNumber(d[4]);
        if (d[4] == null) missingPool++;
        if (sales == null) missingSales++;
        if (!prizes.length) missingAnnouncement++;
        // 「8 亿升级档」是 2026 新规产物，只统计新规施行后的期数，否则历史旧奖级的期数会被误算进来
        if (trackUpgrade && String(d[1]) >= GAME.newRuleDate) {
          newRuleDraws++;
          if (pre != null && pre >= GAME.upgradePool) upgraded++; else basic++;
        }
        var drawMoney = 0;
        for (var j = 0; j < prizes.length; j++) {
          var name = String(prizes[j][0]), cnt = Number(prizes[j][1]) || 0, amt = Number(prizes[j][2]) || 0;
          // 双色球只聚合常规 6 个奖级；福运奖 / 派奖特别奖 / 翻番奖单独显示在开奖公告里，不混入常规奖级统计
          if (filter && !filter.test(name)) continue;
          var L = levels[name] || (levels[name] = { name: name, draws: 0, notes: 0, money: 0 });
          // draws 统计「真正有人中奖的期数」（官网每期都会列出全部奖级，含 0 注的，直接计数没有意义）
          if (cnt > 0) L.draws++;
          L.notes += cnt; L.money += cnt * amt;
          drawMoney += cnt * amt;
          if (name === '一等奖') jackpot.push({ issue: d[0], date: d[1], count: cnt, amount: amt, prePool: pre });
        }
        totalMoney += drawMoney;
        // 只统计「有开奖公告」且销量可解析的期次：早期期次官网未公布明细，若按 0 计入会严重拉低平均返奖率
        if (sales != null && sales > 0 && prizes.length) {
          totalSales += sales;
          payout.push({ issue: d[0], date: d[1], sales: sales, money: drawMoney, rate: drawMoney / sales });
        }
      }
      var rates = payout.map(function (x) { return x.rate; });
      return {
        levels: levels,
        levelList: Object.keys(levels).map(function (k) { return levels[k]; })
          .sort(function (a, b) { return b.money - a.money; }),
        jackpot: jackpot,                     // 最新在前
        payout: payout,                       // 最新在前，含返奖率
        payoutAvg: +mean(rates).toFixed(4),
        payoutMedian: +median(rates).toFixed(4),
        payoutMin: rates.length ? +minOf(rates).toFixed(4) : 0,
        payoutMax: rates.length ? +maxOf(rates).toFixed(4) : 0,
        totalMoney: totalMoney, totalSales: totalSales,
        overallRate: totalSales > 0 ? totalMoney / totalSales : 0,
        upgradedDraws: trackUpgrade ? upgraded : 0,
        basicDraws: trackUpgrade ? basic : 0,
        newRuleDraws: trackUpgrade ? newRuleDraws : n,
        missingPool: missingPool, missingSales: missingSales, missingAnnouncement: missingAnnouncement,
        hasAnnouncement: jackpot.length
      };
    }

    // 单个号码的滑动窗口出现次数（chrono 顺序；窗口不足处为 null）
    function rollingOccurrence(raw, zone, num, win) {
      var chrono = raw.slice().reverse();
      var idx = zone === 'f' ? 2 : 3;
      var hit = chrono.map(function (d) { return d[idx].indexOf(num) >= 0 ? 1 : 0; });
      var out = new Array(chrono.length).fill(null);
      var acc = 0;
      for (var i = 0; i < hit.length; i++) {
        acc += hit[i];
        if (i >= win) acc -= hit[i - win];
        if (i >= win - 1) out[i] = acc;
      }
      return { series: out, labels: chrono.map(function (d) { return d[0]; }), win: win };
    }

    // ================= 预测（纯统计，仅供娱乐） =================
    var RECENT_WIN = 50;

    var PRED_METHODS = {};
    ['ensemble', 'freq', 'recent', 'omit', 'follow', 'hotcold', 'sumrange'].forEach(function (key) {
      PRED_METHODS[key] = { name: { ensemble: '综合加权', freq: '频次加权', recent: '近期热度', omit: '遗漏回补', follow: '转移跟随', hotcold: '冷热混合', sumrange: '和值区间' }[key], desc: GAME.pred.descs[key] };
    });
    // 只有「单一信号」的方法才直接用自己的评分；ensemble / hotcold / sumrange 走综合加权
    // （注意：ensemble 不能出现在这里，否则会退化为 rankNorm(全零数组) —— 评分变成按号码序号排序）
    var SCORE_BASED = { freq: 1, recent: 1, omit: 1, follow: 1 };

    // 从开奖数据构建预测所需的统计量（rows 最新在前）
    function buildPredStats(rows) {
      var n = rows.length;
      var freqF = new Array(FMAX).fill(0), freqB = new Array(BMAX).fill(0);
      var recentF = new Array(FMAX).fill(0), recentB = new Array(BMAX).fill(0);
      var omitF = new Array(FMAX).fill(n), omitB = new Array(BMAX).fill(n);
      var prevPosF = new Array(FMAX).fill(-1), prevPosB = new Array(BMAX).fill(-1);
      var gapsF = [], gapsB = [], i, j, k;
      for (i = 0; i < FMAX; i++) gapsF.push([]);
      for (i = 0; i < BMAX; i++) gapsB.push([]);
      var transF = [], transB = [];
      for (i = 0; i < FMAX; i++) transF.push(new Array(FMAX).fill(0));
      for (i = 0; i < BMAX; i++) transB.push(new Array(BMAX).fill(0));
      var sumHist = {}, sumMax = 0, sumMode = 0;

      for (var pos = 0; pos < n; pos++) {
        var f = rows[pos][2], b = rows[pos][3], s = 0;
        for (j = 0; j < f.length; j++) {
          var v = f[j];
          freqF[v]++; s += v;
          if (pos < RECENT_WIN) recentF[v]++;
          if (omitF[v] === n) omitF[v] = pos;
          if (pos > 0) { var nf = rows[pos - 1][2]; for (k = 0; k < nf.length; k++) transF[v][nf[k]]++; }
        }
        sumHist[s] = (sumHist[s] || 0) + 1;
        if (sumHist[s] > sumMax) { sumMax = sumHist[s]; sumMode = s; }
        for (j = 0; j < b.length; j++) {
          var v2 = b[j];
          freqB[v2]++;
          if (pos < RECENT_WIN) recentB[v2]++;
          if (omitB[v2] === n) omitB[v2] = pos;
          if (pos > 0) { var nb = rows[pos - 1][3]; for (k = 0; k < nb.length; k++) transB[v2][nb[k]]++; }
        }
      }
      var chrono = rows.slice().reverse();
      for (i = 0; i < chrono.length; i++) {
        var cf = chrono[i][2], cb = chrono[i][3];
        for (j = 0; j < cf.length; j++) { v = cf[j]; if (prevPosF[v] !== -1) gapsF[v].push(i - prevPosF[v] - 1); prevPosF[v] = i; }
        for (j = 0; j < cb.length; j++) { v = cb[j]; if (prevPosB[v] !== -1) gapsB[v].push(i - prevPosB[v] - 1); prevPosB[v] = i; }
      }
      var avgOmitF = new Array(FMAX).fill(0), avgOmitB = new Array(BMAX).fill(0);
      for (i = 1; i <= FRONT_MAX; i++) avgOmitF[i] = mean(gapsF[i]);
      for (i = 1; i <= BACK_MAX; i++) avgOmitB[i] = mean(gapsB[i]);
      return {
        n: n, freqF: freqF, freqB: freqB,
        recentF: recentF, recentB: recentB,
        omitF: omitF, omitB: omitB,
        avgOmitF: avgOmitF, avgOmitB: avgOmitB,
        transF: transF, transB: transB,
        lastF: rows[0][2], lastB: rows[0][3],
        sumMode: sumMode,
        sumLo: Math.max(MIN_SUM, sumMode - 12), sumHi: Math.min(MAX_SUM, sumMode + 12)
      };
    }

    function rawScore(kind, st) {
      var sF = new Array(FMAX).fill(0), sB = new Array(BMAX).fill(0), i, j;
      var win = Math.min(RECENT_WIN, st.n) || 1;
      if (kind === 'freq') {
        for (i = 1; i <= FRONT_MAX; i++) sF[i] = st.freqF[i] / st.n * 100;
        for (i = 1; i <= BACK_MAX; i++) sB[i] = st.freqB[i] / st.n * 100;
      } else if (kind === 'recent') {
        for (i = 1; i <= FRONT_MAX; i++) sF[i] = st.recentF[i] / win * 100;
        for (i = 1; i <= BACK_MAX; i++) sB[i] = st.recentB[i] / win * 100;
      } else if (kind === 'omit') {
        for (i = 1; i <= FRONT_MAX; i++) sF[i] = st.omitF[i] === st.n ? 999 : (st.avgOmitF[i] > 0 ? st.omitF[i] / st.avgOmitF[i] : 0);
        for (i = 1; i <= BACK_MAX; i++) sB[i] = st.omitB[i] === st.n ? 999 : (st.avgOmitB[i] > 0 ? st.omitB[i] / st.avgOmitB[i] : 0);
      } else if (kind === 'follow') {
        for (i = 1; i <= FRONT_MAX; i++) {
          var v = 0;
          for (j = 0; j < st.lastF.length; j++) {
            var a = st.lastF[j], denom = st.freqF[a] - 1;
            if (denom > 0) v += st.transF[a][i] / denom * 100;
          }
          sF[i] = v;
        }
        for (i = 1; i <= BACK_MAX; i++) {
          var v2 = 0;
          for (j = 0; j < st.lastB.length; j++) {
            var a2 = st.lastB[j], denom2 = st.freqB[a2] - 1;
            if (denom2 > 0) v2 += st.transB[a2][i] / denom2 * 100;
          }
          sB[i] = v2;
        }
      }
      return { sF: sF, sB: sB };
    }

    // 排名分归一化：排名越靠前分越高（0~100）
    function rankNorm(sc) {
      function zone(arr, maxNum) {
        var list = [], i;
        for (i = 1; i <= maxNum; i++) list.push({ num: i, v: arr[i] });
        list.sort(function (a, b) { return b.v - a.v || a.num - b.num; });
        var out = new Array(maxNum + 1);
        list.forEach(function (it, idx) { out[it.num] = (maxNum - 1 - idx) / (maxNum - 1) * 100; });
        return out;
      }
      return { sF: zone(sc.sF, FRONT_MAX), sB: zone(sc.sB, BACK_MAX) };
    }

    function avgScores(list) {
      var sF = new Array(FMAX).fill(0), sB = new Array(BMAX).fill(0), i;
      for (i = 1; i <= FRONT_MAX; i++) { var a = 0; for (var q = 0; q < list.length; q++) a += list[q].sF[i]; sF[i] = a / list.length; }
      for (i = 1; i <= BACK_MAX; i++) { var b = 0; for (var q2 = 0; q2 < list.length; q2++) b += list[q2].sB[i]; sB[i] = b / list.length; }
      return { sF: sF, sB: sB };
    }

    function scoreFor(m, st) {
      if (SCORE_BASED[m]) return rankNorm(rawScore(m, st));
      return avgScores([
        rankNorm(rawScore('freq', st)), rankNorm(rawScore('recent', st)),
        rankNorm(rawScore('omit', st)), rankNorm(rawScore('follow', st))
      ]);
    }

    function topN(sArr, maxNum, k) {
      var l = [];
      for (var i = 1; i <= maxNum; i++) l.push({ num: i, v: sArr[i] });
      l.sort(function (a, b) { return b.v - a.v || a.num - b.num; });
      return l.slice(0, k);
    }

    var FRONT_POOL = [], BACK_POOL = [];
    for (var _p = 1; _p <= FRONT_MAX; _p++) FRONT_POOL.push(_p);
    for (var _q = 1; _q <= BACK_MAX; _q++) BACK_POOL.push(_q);

    function pickHotCold(st, rng) {
      var hc = GAME.pred.hotCold, i, sortedF = [];
      for (i = 1; i <= FRONT_MAX; i++) sortedF.push(i);
      sortedF.sort(function (a, b) { return st.freqF[b] - st.freqF[a] || a - b; });
      var f = Shared.sampleUniform(sortedF.slice(0, hc.front.hotTop), hc.front.hotPick, rng);
      if (hc.front.coldPick) f = f.concat(Shared.sampleUniform(sortedF.slice(-hc.front.hotTop), hc.front.coldPick, rng));
      if (hc.front.midPick) f = f.concat(Shared.sampleUniform(sortedF.slice(hc.front.hotTop, sortedF.length - hc.front.hotTop), hc.front.midPick, rng));
      f.sort(function (a, b) { return a - b; });
      var sortedB = [];
      for (i = 1; i <= BACK_MAX; i++) sortedB.push(i);
      sortedB.sort(function (a, b) { return st.freqB[b] - st.freqB[a] || a - b; });
      var b = Shared.sampleUniform(sortedB.slice(0, hc.back.hotTop), hc.back.hotPick, rng);
      if (hc.back.coldPick) b = b.concat(Shared.sampleUniform(sortedB.slice(-hc.back.hotTop), hc.back.coldPick, rng));
      b.sort(function (a, b2) { return a - b2; });
      return { f: f, b: b };
    }

    function pickSumRange(st, rng) {
      var SR = GAME.pred.sumRange;
      var tries = 0;
      while (tries++ < SR.tries) {
        var f = Shared.sampleUniform(FRONT_POOL, FRONT_PICK, rng);
        var s = sum(f);
        if (s >= st.sumLo && s <= st.sumHi) {
          var odd = f.filter(function (x) { return x % 2 === 1; }).length;
          var big = f.filter(function (x) { return x >= BIG_START; }).length;
          var z1 = f.filter(function (x) { return x <= ZONE1_END; }).length;
          var z2 = f.filter(function (x) { return x > ZONE1_END && x <= ZONE2_END; }).length;
          var z3 = f.filter(function (x) { return x > ZONE2_END; }).length;
          if (odd >= SR.oddMin && odd <= SR.oddMax && big >= SR.bigMin && big <= SR.bigMax &&
            z1 >= SR.zoneMins[0] && z2 >= SR.zoneMins[1] && z3 >= SR.zoneMins[2]) {
            return { f: f, b: Shared.sampleUniform(BACK_POOL, BACK_PICK, rng) };
          }
        }
      }
      return { f: Shared.sampleUniform(FRONT_POOL, FRONT_PICK, rng), b: Shared.sampleUniform(BACK_POOL, BACK_PICK, rng) };
    }

    function predictMethod(m, st, k, rng) {
      var out = [], i;
      for (i = 0; i < k; i++) {
        if (m === 'hotcold') out.push(pickHotCold(st, rng));
        else if (m === 'sumrange') out.push(pickSumRange(st, rng));
        else {
          var sc = scoreFor(m, st);
          var wF = {}, wB = {}, x;
          for (x = 1; x <= FRONT_MAX; x++) wF[x] = sc.sF[x] + 1;
          for (x = 1; x <= BACK_MAX; x++) wB[x] = sc.sB[x] + 1;
          out.push({ f: Shared.sampleWeighted(FRONT_POOL, wF, FRONT_PICK, rng), b: Shared.sampleWeighted(BACK_POOL, wB, BACK_PICK, rng) });
        }
      }
      return out;
    }

    function countMatch(pred, actual) {
      var c = 0;
      for (var i = 0; i < pred.length; i++) if (actual.indexOf(pred[i]) >= 0) c++;
      return c;
    }

    // 单注中奖评估（固定奖按基本档估算，一/二等奖为浮动奖金不计入）
    function evaluatePick(pick, target) {
      var hf = countMatch(pick.f, target[2]);
      var hb = countMatch(pick.b, target[3]);
      var lv = Shared.prizeLevelByHit(hf, hb);
      return { hf: hf, hb: hb, level: lv, money: Shared.prizeFixedMoney(lv, false) };
    }

    // 二项比例相对基准的正态近似 z 分数：|z| ≥ 2 视为统计上显著偏离随机基准
    function zScore(p, p0, n) {
      if (!(n > 0)) return 0;
      var sd = Math.sqrt(p0 * (1 - p0) / n);
      return sd > 0 ? (p - p0) / sd : 0;
    }

    // 历史回测：用「该期之前的所有数据」预测该期，对照纯随机基准。
    // seed 固定 → 结果可复现。指标：平均命中数、≥1/≥3 命中率、任一中奖率、平均固定奖/注、
    // 期望净回报、相对随机基准的显著性 z 分数；opts.segments 为 true 时额外给出近半 / 早半分段对比。
    function backtest(rows, opts) {
      opts = opts || {};
      var K = opts.periods || 100;          // 回测期数
      var trials = opts.trials || 3;        // 每期重复抽样次数（降低随机噪声）
      var seed = opts.seed == null ? 20260101 : opts.seed;
      var minHistory = opts.minHistory == null ? 200 : opts.minHistory;
      var methods = opts.methods || ['ensemble', 'freq', 'recent', 'omit', 'follow', 'hotcold', 'sumrange'];
      var withSeg = !!opts.segments;
      var targetStart = opts.targetStart || 0;
      var targetEnd = opts.targetEnd == null ? rows.length : opts.targetEnd;
      var i, t, k;

      function newAgg() {
        return { fh: 0, bh: 0, hit1: 0, hit3: 0, bhit1: 0, win: 0, money: 0, levels: {}, t: 0 };
      }
      var agg = {}, seg = {};
      for (i = 0; i < methods.length; i++) {
        agg[methods[i]] = newAgg();
        if (withSeg) seg[methods[i]] = { recent: newAgg(), early: newAgg() };
      }
      var half = withSeg ? Math.floor(K / 2) : 0;

      var done = 0;
      for (t = targetStart; t < targetStart + K && t < targetEnd && rows.length - t - 1 >= minHistory; t++) {
        var target = rows[t];
        var st = buildPredStats(rows.slice(t + 1));
        var segKey = withSeg ? (done < half ? 'recent' : 'early') : null;
        for (i = 0; i < methods.length; i++) {
          var mm = methods[i];
          var rng = Shared.mulberry32(seed + i * 7919);   // 每种方法用同一条随机流，横向可比
          for (k = 0; k < trials; k++) {
            var picks = predictMethod(mm, st, 1, rng)[0];
            var ev = evaluatePick(picks, target);
            var a = agg[mm];
            a.fh += ev.hf; a.bh += ev.hb;
            a.hit1 += ev.hf >= 1 ? 1 : 0;
            a.hit3 += ev.hf >= 3 ? 1 : 0;
            a.bhit1 += ev.hb >= 1 ? 1 : 0;
            if (ev.level) { a.win++; a.money += ev.money; a.levels[ev.level] = (a.levels[ev.level] || 0) + 1; }
            a.t++;
            if (segKey) {
              var s = seg[mm][segKey];
              s.fh += ev.hf; s.bh += ev.hb;
              s.hit1 += ev.hf >= 1 ? 1 : 0;
              s.hit3 += ev.hf >= 3 ? 1 : 0;
              s.bhit1 += ev.hb >= 1 ? 1 : 0;
              if (ev.level) { s.win++; s.money += ev.money; s.levels[ev.level] = (s.levels[ev.level] || 0) + 1; }
              s.t++;
            }
          }
        }
        done++;
      }

      // 纯随机基准：组合数学精确值
      var totalWays = Shared.comb(FRONT_MAX, FRONT_PICK) * Shared.comb(BACK_MAX, BACK_PICK);
      var baseF = FRONT_PICK * FRONT_PICK / FRONT_MAX;
      var baseB = BACK_PICK * BACK_PICK / BACK_MAX;
      var base1 = 1 - Shared.comb(FRONT_MAX - FRONT_PICK, FRONT_PICK) / Shared.comb(FRONT_MAX, FRONT_PICK);
      var base3 = 0;
      for (var fh = 3; fh <= FRONT_PICK; fh++) {
        base3 += Shared.comb(FRONT_PICK, fh) * Shared.comb(FRONT_MAX - FRONT_PICK, FRONT_PICK - fh);
      }
      base3 /= Shared.comb(FRONT_MAX, FRONT_PICK);
      var baseB1 = 1 - Shared.comb(BACK_MAX - BACK_PICK, BACK_PICK) / Shared.comb(BACK_MAX, BACK_PICK);
      // 随机一注「任一中奖」概率与固定奖期望：枚举全部命中个数组合精确求和
      var baseWin = 0, basePrize = 0;
      for (var f = 0; f <= FRONT_PICK; f++) {
        for (var b = 0; b <= BACK_PICK; b++) {
          var ways = Shared.comb(FRONT_PICK, f) * Shared.comb(FRONT_MAX - FRONT_PICK, FRONT_PICK - f) *
            Shared.comb(BACK_PICK, b) * Shared.comb(BACK_MAX - BACK_PICK, BACK_PICK - b);
          if (!ways) continue;
          var prob = ways / totalWays;
          var lv = Shared.prizeLevelByHit(f, b);
          if (lv) baseWin += prob;
          basePrize += prob * Shared.prizeFixedMoney(lv, false);
        }
      }

      function summarize(a) {
        if (!a.t) return null;
        var lvList = Object.keys(a.levels).map(Number).sort(function (x, y) { return x - y; });
        return {
          sample: a.t,
          frontAvg: a.fh / a.t, backAvg: a.bh / a.t,
          frontHit1: a.hit1 / a.t, frontHit3: a.hit3 / a.t, backHit1: a.bhit1 / a.t,
          winRate: a.win / a.t,
          avgPrize: a.money / a.t,
          netExpect: a.money / a.t - GAME.price,          // 每注成本（大乐透 2 元未追加），浮动奖按 0 计
          frontHit1Z: zScore(a.hit1 / a.t, base1, a.t),
          winZ: zScore(a.win / a.t, baseWin, a.t),
          levelDist: lvList.map(function (lv) { return { level: lv, notes: a.levels[lv] }; })
        };
      }

      var results = methods.map(function (m) {
        var s = summarize(agg[m]);
        if (!s) return { method: m, name: (PRED_METHODS[m] || {}).name || m, sample: 0 };
        var r = {
          method: m, name: (PRED_METHODS[m] || {}).name || m,
          sample: s.sample,
          frontAvg: s.frontAvg, backAvg: s.backAvg,
          frontHit1: s.frontHit1, frontHit3: s.frontHit3, backHit1: s.backHit1,
          winRate: s.winRate, avgPrize: s.avgPrize, netExpect: s.netExpect,
          frontHit1Z: s.frontHit1Z, winZ: s.winZ, levelDist: s.levelDist,
          frontDelta: s.frontAvg - baseF
        };
        if (withSeg) r.segments = { recent: summarize(seg[m].recent), early: summarize(seg[m].early) };
        return r;
      });

      var out = {
        periods: done, trials: trials, seed: seed, methods: results,
        baseline: {
          frontAvg: baseF, backAvg: baseB, frontHit1: base1, frontHit3: base3, backHit1: baseB1,
          winRate: baseWin, avgPrize: basePrize, netExpect: basePrize - GAME.price
        }
      };
      if (withSeg) out.segHalf = half;
      return out;
    }

    // ---------- 阶段 4：可复现策略实验（训练 / 保留段、多种子、随机对照） ----------
    function clampExperimentInt(v, min, max, dflt) {
      var n = Number(v);
      if (!isFinite(n)) return dflt;
      return Math.max(min, Math.min(max, Math.floor(n)));
    }

    function strategyRole(method) {
      var roles = {
        ensemble: '综合四项信号',
        freq: '全期频次信号',
        recent: '近期窗口信号',
        omit: '遗漏回补信号',
        follow: '转移跟随信号',
        hotcold: '冷热分层抽样',
        sumrange: '结构约束抽样'
      };
      return roles[method] || '统计策略';
    }

    function strategyAblationGroup(method) {
      if (method === 'ensemble') return '综合策略；单项信号见 freq / recent / omit / follow';
      if (['freq', 'recent', 'omit', 'follow'].indexOf(method) >= 0) return '综合策略的单信号消融';
      return '独立结构策略';
    }

    function emptySegmentAgg() {
      return { sample: 0, wins: 0, frontHits: 0, backHits: 0, money: 0, winRates: [], frontHitRates: [], runs: 0 };
    }

    function aggregateSegment(runs) {
      var by = {};
      var baseline = runs[0] && runs[0].baseline;
      var periods = runs.reduce(function (sum, run) { return sum + (run && run.periods || 0); }, 0);
      runs.forEach(function (run) {
        if (!run || !Array.isArray(run.methods)) return;
        run.methods.forEach(function (m) {
          if (!m.sample) return;
          var a = by[m.method] || (by[m.method] = emptySegmentAgg());
          var wins = Math.round(m.winRate * m.sample);
          a.sample += m.sample;
          a.wins += wins;
          a.frontHits += m.frontAvg * m.sample;
          a.backHits += m.backAvg * m.sample;
          a.money += m.avgPrize * m.sample;
          a.winRates.push(m.winRate);
          a.frontHitRates.push(m.frontHit1);
          a.runs += 1;
        });
      });
      var methods = Object.keys(by).map(function (key) {
        var a = by[key];
        var winRate = a.sample ? a.wins / a.sample : 0;
        var ci = wilsonInterval(a.wins, a.sample);
        var seedMean = a.winRates.length ? mean(a.winRates) : 0;
        var seedSd = a.winRates.length > 1 ? stdDev(a.winRates) : 0;
        return {
          method: key,
          name: (PRED_METHODS[key] || {}).name || key,
          sample: a.sample,
          wins: a.wins,
          winRate: winRate,
          ci: ci,
          seedMean: seedMean,
          seedSd: seedSd,
          frontAvg: a.sample ? a.frontHits / a.sample : 0,
          backAvg: a.sample ? a.backHits / a.sample : 0,
          avgPrize: a.sample ? a.money / a.sample : 0,
          winRateBySeed: a.winRates,
          frontHit1BySeed: a.frontHitRates,
          runs: a.runs
        };
      });
      return { methods: methods, baseline: baseline, periods: periods, runs: runs.length };
    }

    function stabilitySummary(tuning, holdout, baseline) {
      if (!tuning || !holdout || !tuning.sample || !holdout.sample || !baseline) {
        return { state: 'insufficient', label: '样本不足', drift: null, sameSign: false };
      }
      var tuningAbove = tuning.winRate > baseline.winRate;
      var holdoutAbove = holdout.winRate > baseline.winRate;
      var sameSign = tuningAbove === holdoutAbove;
      var drift = Math.abs(tuning.winRate - holdout.winRate);
      var state = !sameSign ? 'reversed' : drift > 0.02 ? 'drift' : 'stable';
      var label = !sameSign ? '两段方向反转' : drift > 0.02 ? '两段有漂移' : '两段同向';
      return { state: state, label: label, drift: drift, sameSign: sameSign, tuningAbove: tuningAbove, holdoutAbove: holdoutAbove };
    }

    function experimentVerdict(m, tuning, holdout, baseline, stability) {
      if (!holdout || !holdout.sample) return '保留段样本不足';
      if (stability.state === 'reversed') return '方向在保留段反转，结果不稳定';
      if (holdout.winRate <= baseline.winRate) return '保留段未优于随机基准';
      if (m.adjustedP < 0.05 && holdout.ci.lo > baseline.winRate && stability.state === 'stable') {
        return '保留段显示同向优势；样本仍有限，不构成预测依据';
      }
      return '两段同向，但未达校正显著水平，需更多样本';
    }

    function experiment(rows, opts) {
      opts = opts || {};
      var totalRows = Array.isArray(rows) ? rows.length : 0;
      var minHistory = opts.minHistory == null ? 200 : Number(opts.minHistory);
      var holdoutPeriods = clampExperimentInt(opts.holdoutPeriods, 5, 50, 20);
      var tuningPeriods = clampExperimentInt(opts.tuningPeriods, 10, 200, 50);
      var seedCount = clampExperimentInt(opts.seedCount, 1, 5, 3);
      var trials = clampExperimentInt(opts.trials, 1, 20, 2);
      var baseSeed = opts.seed == null ? 20260101 : Number(opts.seed) || 20260101;
      var methods = opts.methods || Object.keys(PRED_METHODS);
      var seeds = [];
      for (var s = 0; s < seedCount; s++) seeds.push(baseSeed + s * 7919);

      var available = totalRows >= minHistory + holdoutPeriods + 1;
      if (!available) {
        return {
          available: false,
          reason: '历史样本不足：至少需要 ' + minHistory + ' 期训练样本与保留集，当前 ' + totalRows + ' 期。',
          totalRows: totalRows,
          minHistory: minHistory,
          holdoutPeriods: holdoutPeriods,
          tuningPeriods: tuningPeriods,
          seeds: seeds,
          seedCount: seeds.length,
          trials: trials,
          methods: []
        };
      }

      function runSegment(rows, offset, count, label) {
        if (count <= 0) return null;
        var runs = seeds.map(function (seed) {
          return backtest(rows, {
            targetStart: offset,
            targetEnd: offset + count,
            periods: count,
            trials: trials,
            minHistory: minHistory,
            seed: seed,
            methods: methods,
            segments: false
          });
        });
        var agg = aggregateSegment(runs);
        agg.label = label;
        agg.periods = count;
        return agg;
      }

      var holdout = runSegment(rows, 0, holdoutPeriods, 'holdout');
      var tuning = runSegment(rows, holdoutPeriods, tuningPeriods, 'tuning');
      var baseline = (holdout && holdout.baseline) || (tuning && tuning.baseline);

      var methodsOut = methods.map(function (method) {
        var t = tuning && tuning.methods.find(function (x) { return x.method === method; });
        var h = holdout && holdout.methods.find(function (x) { return x.method === method; });
        var sample = (t ? t.sample : 0) + (h ? h.sample : 0);
        var wins = (t ? t.wins : 0) + (h ? h.wins : 0);
        var winRate = sample ? wins / sample : 0;
        var ci = wilsonInterval(wins, sample);
        var z = baseline ? zScore(winRate, baseline.winRate, sample) : 0;
        var p = twoSidedP(z);
        var adjustedP = bonferroniP(p, methods.length);
        var riskDiff = baseline ? winRate - baseline.winRate : 0;
        var effectSize = baseline ? 2 * (Math.asin(Math.sqrt(Math.max(0, Math.min(1, winRate)))) - Math.asin(Math.sqrt(Math.max(0, Math.min(1, baseline.winRate))))) : 0;
        var stability = stabilitySummary(t, h, baseline);
        var entry = {
          method: method,
          name: (PRED_METHODS[method] || {}).name || method,
          desc: (PRED_METHODS[method] || {}).desc || '',
          role: strategyRole(method),
          ablationGroup: strategyAblationGroup(method),
          tuning: t,
          holdout: h,
          sample: sample,
          wins: wins,
          winRate: winRate,
          ci: ci,
          z: z,
          p: p,
          adjustedP: adjustedP,
          riskDiff: riskDiff,
          effectSize: effectSize,
          stability: stability
        };
        entry.verdict = experimentVerdict(entry, t, h, baseline, stability);
        return entry;
      });

      return {
        available: true,
        totalRows: totalRows,
        minHistory: minHistory,
        holdoutPeriods: holdout.periods,
        tuningPeriods: tuning ? tuning.periods : 0,
        trials: trials,
        seeds: seeds,
        seedCount: seeds.length,
        methods: methodsOut,
        baseline: baseline,
        splits: {
          holdout: { periods: holdout.periods, sample: holdout.methods.reduce(function (sum, m) { return sum + m.sample; }, 0) },
          tuning: tuning ? { periods: tuning.periods, sample: tuning.methods.reduce(function (sum, m) { return sum + m.sample; }, 0) } : null
        },
        disclaimer: '保留集仅作样本外检查；不要根据同一保留集反复挑选策略。历史偏差不能预测下期开奖结果。'
      };
    }

    // ---------- 随机性实验室：分段体检 / 长期模拟 ----------
    // 区块判定取前区 / 后区 p 值中更显著的一个：<0.001 异常(bad)，<0.05 需留意(warn)
    function auditFlag(pf, pb) {
      var p = Math.min(pf, pb);
      return p < 0.001 ? 'bad' : (p < 0.05 ? 'warn' : 'ok');
    }

    // 分段均匀性体检：把历史按期号从新到旧切成每块 size 期，逐块做卡方均匀性检验（按从旧到新返回）
    function chunkAudit(rows, opts) {
      opts = opts || {};
      var size = Math.max(30, Math.floor(opts.size || 500));
      var blocks = [];
      for (var end = rows.length; end > 0; end -= size) {
        var block = rows.slice(Math.max(0, end - size), end); // block[0] 较新，block[len-1] 较旧
        var cf = {}, cb = {}, i, r, a, b;
        for (i = 0; i < block.length; i++) {
          r = block[i];
          for (a = 0; a < r[2].length; a++) cf[r[2][a]] = (cf[r[2][a]] || 0) + 1;
          for (b = 0; b < r[3].length; b++) cb[r[3][b]] = (cb[r[3][b]] || 0) + 1;
        }
        var ff = [], bb = [];
        for (i = 1; i <= FRONT_MAX; i++) ff[i] = cf[i] || 0;
        for (i = 1; i <= BACK_MAX; i++) bb[i] = cb[i] || 0;
        var tf = uniformityTest(ff, block.length, FRONT_PICK, FRONT_MAX);
        var tb = uniformityTest(bb, block.length, BACK_PICK, BACK_MAX);
        blocks.push({
          from: String(block[block.length - 1][0]), to: String(block[0][0]),
          fromDate: block[block.length - 1][1], toDate: block[0][1],
          n: block.length, front: tf, back: tb,
          flag: auditFlag(tf.pValue, tb.pValue)
        });
      }
      return blocks;
    }

    // 单注固定奖收益分布：枚举 (f, b) 的精确概率；一、二等奖为浮动奖，不计入固定奖分布（单列 pFloat）
    function payoutDistribution(opts) {
      opts = opts || {};
      var upgraded = !!opts.upgraded, fuyun = !!(GAME.fuyun && opts.fuyun);
      var pF = [], pB = [], i, j;
      for (i = 0; i <= FRONT_PICK; i++) pF[i] = Shared.comb(FRONT_PICK, i) * Shared.comb(FRONT_MAX - FRONT_PICK, FRONT_PICK - i) / Shared.comb(FRONT_MAX, FRONT_PICK);
      for (j = 0; j <= BACK_PICK; j++) pB[j] = Shared.comb(BACK_PICK, j) * Shared.comb(BACK_MAX - BACK_PICK, BACK_PICK - j) / Shared.comb(BACK_MAX, BACK_PICK);
      var map = {}, pFloat = 0, pAnyFixed = 0;
      for (i = 0; i <= FRONT_PICK; i++) {
        for (j = 0; j <= BACK_PICK; j++) {
          var p = pF[i] * pB[j];
          if (!p) continue;
          var lv = Shared.prizeLevelByHit(i, j);
          if (GAME.fuyun && fuyun && (i + '+' + j) === GAME.fuyun.cond) lv = GAME.fuyun.level;
          if (!lv || lv <= 2) {
            if (lv) pFloat += p;
            map[0] = (map[0] || 0) + p;
            continue;
          }
          var fx = Shared.prizeFixedMoney(lv, upgraded);
          map[fx] = (map[fx] || 0) + p;
          pAnyFixed += p;
        }
      }
      var outcomes = Object.keys(map).map(Number).sort(function (a, b) { return a - b; })
        .map(function (pay) { return { pay: pay, p: map[pay] }; });
      var expPay = 0;
      outcomes.forEach(function (o) { expPay += o.pay * o.p; });
      return { outcomes: outcomes, pFloat: pFloat, pAnyFixed: pAnyFixed, expectedFixed: expPay };
    }

    // 长期模拟：每期买 1 注（price 元），连买 periods 期、重复 runs 次，观察净收益分布。
    // 只计固定奖（一、二等奖概率约千万分之一，对分布几乎无影响，单独以 pFloat / 说明文字交代）。
    function monteCarlo(opts) {
      opts = opts || {};
      var periods = Math.max(1, Math.floor(opts.periods || 520));
      var runs = Math.max(50, Math.floor(opts.runs || 1200));
      var seed = opts.seed == null ? 20261224 : opts.seed;
      var price = GAME.price;
      var dist = payoutDistribution(opts);
      var outs = dist.outcomes, cdf = [], acc = 0;
      outs.forEach(function (o) { acc += o.p; cdf.push(acc); });
      var rng = Shared.mulberry32(seed);
      var nets = [], sumNet = 0, sumPay = 0, profit = 0, anyWin = 0, r, i;
      for (r = 0; r < runs; r++) {
        var paySum = 0;
        for (i = 0; i < periods; i++) {
          var u = rng(), lo = 0, hi = cdf.length - 1;
          while (lo < hi) { var mid = (lo + hi) >> 1; if (cdf[mid] < u) lo = mid + 1; else hi = mid; }
          paySum += outs[lo].pay;
        }
        var net = paySum - periods * price;
        nets.push(net); sumNet += net; sumPay += paySum;
        if (net >= 0) profit++;
        if (paySum > 0) anyWin++;
      }
      var sorted = nets.slice().sort(function (a, b) { return a - b; });
      function q(p) { return sorted[Math.min(runs - 1, Math.max(0, Math.floor(p * runs)))]; }
      var loV = q(0.005), hiV = q(0.995);
      if (hiV === loV) hiV = loV + 1;
      var bins = 26, counts = [], b;
      for (b = 0; b < bins; b++) counts.push(0);
      for (r = 0; r < runs; r++) {
        var x = nets[r], bi;
        if (x <= loV) bi = 0;
        else if (x >= hiV) bi = bins - 1;
        else bi = Math.min(bins - 1, Math.floor((x - loV) / (hiV - loV) * bins));
        counts[bi]++;
      }
      var cost = periods * price;
      return {
        periods: periods, runs: runs, price: price, cost: cost, seed: seed,
        meanNet: sumNet / runs, meanPay: sumPay / runs, medianNet: q(0.5), p5: q(0.05), p95: q(0.95),
        pProfit: profit / runs, pAnyWin: anyWin / runs,
        pFloat: dist.pFloat, pAnyFixed: dist.pAnyFixed, expectedFixed: dist.expectedFixed,
        hist: { lo: loV, hi: hiV, counts: counts, bins: bins, min: sorted[0], max: sorted[runs - 1] }
      };
    }

    return {
      computeAll: computeAll,
      rollingOccurrence: rollingOccurrence,
      sumTheoretical: sumTheoretical,
      SUM_BANDS: SUM_BANDS,
      PRED_METHODS: PRED_METHODS,
      SCORE_BASED: SCORE_BASED,
      RECENT_WIN: RECENT_WIN,
      FRONT_POOL: FRONT_POOL,
      BACK_POOL: BACK_POOL,
      buildPredStats: buildPredStats,
      scoreFor: scoreFor,
      rankNorm: rankNorm,
      rawScore: rawScore,
      topN: topN,
      predictMethod: predictMethod,
      countMatch: countMatch,
      backtest: backtest,
      experiment: experiment,
      movingAvg: movingAvg,
      mean: mean,
      median: median,
      wilsonInterval: wilsonInterval,
      twoSidedP: twoSidedP,
      chiSquareP: chiSquareP,
      bonferroniP: bonferroniP,
      frequencyStat: frequencyStat,
      uniformityTest: uniformityTest,
      pairStat: pairStat,
      chunkAudit: chunkAudit,
      payoutDistribution: payoutDistribution,
      monteCarlo: monteCarlo
    };
  }

  return { create: create };
});