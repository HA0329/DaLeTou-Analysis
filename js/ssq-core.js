/*
 * SsqCore — 双色球历史数据分析核心：纯统计计算（浏览器 / Node 共用，零依赖）
 *
 * 输入 raw：紧凑行数组，最新一期在前，每行为
 *   [期号, 开奖日期, 红球[6], 蓝球[1], 奖池(开奖后滚存), 销量, 开奖公告[[奖级,注数,单注奖金],...]]
 *
 * computeAll(raw) 一次性算出全部统计量，UI 只负责渲染；本文件不触碰 DOM。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./ssq-shared.js'));
  } else {
    root.SsqCore = factory(root.SsqShared);
  }
})(typeof self !== 'undefined' ? self : this, function (Shared) {
  'use strict';

  var FRONT_MAX = Shared.FRONT_MAX, BACK_MAX = Shared.BACK_MAX;
  var FRONT_PICK = Shared.FRONT_PICK, BACK_PICK = Shared.BACK_PICK;
  var ZONE1_END = Math.ceil(FRONT_MAX / 3);          // 11
  var ZONE2_END = ZONE1_END * 2;                     // 22
  var BIG_START = Math.floor(FRONT_MAX / 2) + 1;     // 17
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
        omitStd: +stdDev(g).toFixed(1),
        pressure: avg > 0 ? +(cur[num] / avg).toFixed(2) : (cur[num] > 0 ? 9.99 : 0)
      });
    }
    return out;
  }

  // ---------- 和值理论分布 ----------
  var SUM_BANDS = [[21, 54], [55, 88], [89, 122], [123, 156], [157, 183]];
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
    var chrono = raw.slice().reverse();
    var i, j, k, v;

    var freqFront = new Array(FRONT_MAX + 1).fill(0);
    var freqBack = new Array(BACK_MAX + 1).fill(0);
    var sums = [], oddCounts = [], bigCounts = [], zoneCounts = [], consecInfo = [];
    var spans = [], heads = [], tails = [];
    var backSums = [], backSpans = [];
    var repeatCounts = [], neighborCounts = [], tailGroupCounts = [];
    var repeatSeries = [], neighborSeries = [];
    var acValues = [], mod3Patterns = [];
    var frontPairFreq = {}, frontTripleFreq = {}, backPairFreq = {};
    var coMatrix = [];
    for (i = 0; i <= FRONT_MAX; i++) coMatrix.push(new Array(FRONT_MAX + 1).fill(0));
    var tailOccFront = new Array(10).fill(0), tailOccBack = new Array(10).fill(0);
    var headFreq = new Array(FRONT_MAX + 1).fill(0), tailFreq = new Array(FRONT_MAX + 1).fill(0);

    for (i = 0; i < n; i++) {
      var d = chrono[i], f = d[2], b = d[3];
      var s = 0, odd = 0, big = 0, z1 = 0, z2 = 0, z3 = 0;
      var tailsSeen = {}, distinctTails = 0;
      for (j = 0; j < f.length; j++) {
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
      spans.push(f[f.length - 1] - f[0]);
      heads.push(f[0]);
      tails.push(f[f.length - 1]);
      headFreq[f[0]]++;
      tailFreq[f[f.length - 1]]++;
      backSums.push(sum(b));
      backSpans.push(b.length > 1 ? b[b.length - 1] - b[0] : 0);
      tailGroupCounts.push(f.length - distinctTails);

      var r0 = 0, r1 = 0, r2 = 0;
      for (j = 0; j < f.length; j++) { var m = f[j] % 3; if (m === 0) r0++; else if (m === 1) r1++; else r2++; }
      mod3Patterns.push(r0 + ':' + r1 + ':' + r2);

      var diffSet = {};
      for (j = 0; j < f.length; j++) for (k = j + 1; k < f.length; k++) diffSet[f[k] - f[j]] = 1;
      acValues.push(Object.keys(diffSet).length - (f.length - 1));

      var groups = 0, inRun = false, runLen = 0, maxRun = 0;
      for (j = 1; j < f.length; j++) {
        if (f[j] - f[j - 1] === 1) {
          runLen++;
          if (!inRun) { groups++; inRun = true; }
        } else { inRun = false; runLen = 0; }
        if (runLen + 1 > maxRun) maxRun = runLen + 1;
      }
      if (f.length) maxRun = Math.max(maxRun, 1);
      consecInfo.push({ has: groups > 0, groups: groups, maxRun: maxRun });

      if (i > 0) {
        var pf = chrono[i - 1][2];
        var rep = 0, nb = 0;
        for (j = 0; j < f.length; j++) {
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

      // 蓝球组合（单蓝球没有两两组合，保留字段兼容页面）
      var bpKey = b.join(',');
      backPairFreq[bpKey] = (backPairFreq[bpKey] || 0) + 1;
      for (j = 0; j < f.length; j++) {
        for (k = j + 1; k < f.length; k++) {
          var a1 = f[j], a2 = f[k];
          var pk = a1 < a2 ? a1 + ',' + a2 : a2 + ',' + a1;
          frontPairFreq[pk] = (frontPairFreq[pk] || 0) + 1;
          coMatrix[a1][a2]++; coMatrix[a2][a1]++;
        }
      }
      for (j = 0; j < f.length; j++) {
        for (k = j + 1; k < f.length; k++) {
          for (var l = k + 1; l < f.length; l++) {
            var t = [f[j], f[k], f[l]].sort(function (a, b2) { return a - b2; });
            var tk = t.join(',');
            frontTripleFreq[tk] = (frontTripleFreq[tk] || 0) + 1;
          }
        }
      }
    }

    var frontOmit = omissionFor(raw, FRONT_MAX, freqFront, 2);
    var backOmit = omissionFor(raw, BACK_MAX, freqBack, 3);

    var sumStats = {
      min: minOf(sums), max: maxOf(sums),
      avg: +mean(sums).toFixed(1), median: +median(sums).toFixed(1),
      std: +stdDev(sums).toFixed(1)
    };
    var sumHist = distCounts(sums);

    var oddDist = distCounts(oddCounts);
    var bigDist = distCounts(bigCounts);
    var zoneTotal = [0, 0, 0], zonePatternFreq = {};
    for (i = 0; i < zoneCounts.length; i++) {
      zoneTotal[0] += zoneCounts[i][0]; zoneTotal[1] += zoneCounts[i][1]; zoneTotal[2] += zoneCounts[i][2];
      var zpk = zoneCounts[i].join(':');
      zonePatternFreq[zpk] = (zonePatternFreq[zpk] || 0) + 1;
    }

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

    var backSumStats = {
      min: minOf(backSums), max: maxOf(backSums), avg: +mean(backSums).toFixed(2),
      median: median(backSums), std: +stdDev(backSums).toFixed(2)
    };

    function distSummary(arr, maxKey) {
      var dist = distCounts(arr), rows = [];
      var hi = maxKey == null ? maxOf(arr) : maxKey;
      for (var q = 0; q <= hi; q++) rows.push({ k: q, count: dist[q] || 0, rate: +((dist[q] || 0) / n * 100).toFixed(2) });
      return { dist: dist, rows: rows, avg: +mean(arr).toFixed(3), max: maxOf(arr), zeroRate: +((dist[0] || 0) / n * 100).toFixed(2) };
    }
    var repeat = distSummary(repeatCounts, FRONT_PICK);
    var neighbor = distSummary(neighborCounts, FRONT_PICK);
    var tailGroup = distSummary(tailGroupCounts, FRONT_PICK - 1);
    var acStats = {
      hist: distCounts(acValues), avg: +mean(acValues).toFixed(2),
      min: minOf(acValues), max: maxOf(acValues)
    };
    var mod3Freq = distCounts(mod3Patterns);
    var mod3Top = topFromMap(mod3Freq, 8);

    var pairExpected = n * Shared.comb(FRONT_MAX - 2, FRONT_PICK - 2) / Shared.comb(FRONT_MAX, FRONT_PICK);
    var coTop = [];
    for (i = 1; i <= FRONT_MAX; i++) {
      for (j = i + 1; j <= FRONT_MAX; j++) {
        if (coMatrix[i][j]) coTop.push({ a: i, b: j, count: coMatrix[i][j] });
      }
    }
    coTop.sort(function (x, y) { return y.count - x.count || x.a - y.a || x.b - y.b; });
    var coMax = coTop.length ? coTop[0].count : 0;

    var prizeStats = computePrizeStats(raw, chrono);

    function freqList(maxNum, freqArr) {
      var list = [];
      for (var num = 1; num <= maxNum; num++) list.push({ num: num, count: freqArr[num] });
      return list;
    }
    var frontFreqList = freqList(FRONT_MAX, freqFront).sort(function (a, b) { return b.count - a.count || a.num - b.num; });
    var backFreqList = freqList(BACK_MAX, freqBack).sort(function (a, b) { return b.count - a.count || a.num - b.num; });

    return {
      n: n,
      firstDraw: chrono[0],
      lastDraw: raw[0],
      raw: raw,
      chrono: chrono,
      freqFront: freqFront, freqBack: freqBack,
      frontFreq: freqFront, backFreq: freqBack,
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
      prizeStats: prizeStats,
      frontPairTop: topFromMap(frontPairFreq, 20),
      frontTripleTop: topFromMap(frontTripleFreq, 20),
      backPairTop: topFromMap(backPairFreq, 15)
    };
  }

  // 开奖公告聚合：各奖级累计注数/金额、一等奖走势、返奖率
  function computePrizeStats(raw, chrono) {
    var n = raw.length;
    var levels = {}, jackpot = [], payout = [];
    var totalMoney = 0, totalSales = 0;
    for (var i = 0; i < n; i++) {
      var d = raw[i];
      var prizes = d[6] || [];
      var sales = Number(d[5]) || 0;
      var pre = i + 1 < n ? (Number(raw[i + 1][4]) || 0) : (Number(d[4]) || 0);
      var drawMoney = 0;
      for (var j = 0; j < prizes.length; j++) {
        var name = String(prizes[j][0]), cnt = Number(prizes[j][1]) || 0, amt = Number(prizes[j][2]) || 0;
        // 只聚合标准奖级，特别奖 / 翻番奖单独显示在最新开奖公告里，不混入奖级统计
        if (!/^[一二三四五六]等奖$/.test(name)) continue;
        var L = levels[name] || (levels[name] = { name: name, draws: 0, notes: 0, money: 0 });
        if (cnt > 0) L.draws++;
        L.notes += cnt; L.money += cnt * amt;
        drawMoney += cnt * amt;
        if (name === '一等奖') jackpot.push({ issue: d[0], date: d[1], count: cnt, amount: amt, prePool: pre });
      }
      totalMoney += drawMoney;
      if (sales > 0 && prizes.length) {
        totalSales += sales;
        payout.push({ issue: d[0], date: d[1], sales: sales, money: drawMoney, rate: drawMoney / sales });
      }
    }
    var rates = payout.map(function (x) { return x.rate; });
    return {
      levels: levels,
      levelList: Object.keys(levels).map(function (k) { return levels[k]; })
        .sort(function (a, b) { return b.money - a.money; }),
      jackpot: jackpot,
      payout: payout,
      payoutAvg: +mean(rates).toFixed(4),
      payoutMedian: +median(rates).toFixed(4),
      payoutMin: rates.length ? +minOf(rates).toFixed(4) : 0,
      payoutMax: rates.length ? +maxOf(rates).toFixed(4) : 0,
      totalMoney: totalMoney, totalSales: totalSales,
      overallRate: totalSales > 0 ? totalMoney / totalSales : 0,
      upgradedDraws: 0, basicDraws: 0, newRuleDraws: n,
      hasAnnouncement: jackpot.length
    };
  }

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

  var PRED_METHODS = {
    ensemble: { name: '综合加权', desc: '综合「频次」「近 50 期热度」「遗漏回补」「转移跟随」四项评分，等权平均后按分数加权抽取 5 注。' },
    freq: { name: '频次加权', desc: '按全部历史开奖的出现频率加权抽取，历史越常出的号码越容易被选中。' },
    recent: { name: '近期热度', desc: '只看最近 50 期的出现频率，捕捉近期热号趋势。' },
    omit: { name: '遗漏回补', desc: '当前遗漏期数 ÷ 平均遗漏期数越大优先级越高，押注长期未出号码的「回补」。' },
    follow: { name: '转移跟随', desc: '以上一期开出的 6+1 个号码为种子，统计这些号码开出后下一期的跟随概率。' },
    hotcold: { name: '冷热混合', desc: '每注红球 3 热 + 3 冷（热 = 频次 TOP10，冷 = 频次 BOTTOM10），蓝球按冷热均衡抽取。' },
    sumrange: { name: '和值区间', desc: '红球和值约束在历史最密集区间（众数 ±12），并兼顾奇偶 3:3、大小 3:3、三区至少各 1 个。' }
  };
  var SCORE_BASED = { freq: 1, recent: 1, omit: 1, follow: 1 };

  function buildPredStats(rows) {
    var n = rows.length;
    var FMAX = FRONT_MAX + 1, BMAX = BACK_MAX + 1;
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
    var FMAX = FRONT_MAX + 1, BMAX = BACK_MAX + 1;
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
    var FMAX = FRONT_MAX + 1, BMAX = BACK_MAX + 1;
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
    var i, sortedF = [];
    for (i = 1; i <= FRONT_MAX; i++) sortedF.push(i);
    sortedF.sort(function (a, b) { return st.freqF[b] - st.freqF[a] || a - b; });
    var f = Shared.sampleUniform(sortedF.slice(0, 10), 3, rng)
      .concat(Shared.sampleUniform(sortedF.slice(-10), 3, rng))
      .sort(function (a, b) { return a - b; });
    var sortedB = [];
    for (i = 1; i <= BACK_MAX; i++) sortedB.push(i);
    sortedB.sort(function (a, b) { return st.freqB[b] - st.freqB[a] || a - b; });
    var b = Shared.sampleUniform(sortedB.slice(0, 8), 1, rng);
    return { f: f, b: b };
  }

  function pickSumRange(st, rng) {
    var tries = 0;
    while (tries++ < 5000) {
      var f = Shared.sampleUniform(FRONT_POOL, FRONT_PICK, rng);
      var s = sum(f);
      if (s >= st.sumLo && s <= st.sumHi) {
        var odd = f.filter(function (x) { return x % 2 === 1; }).length;
        var big = f.filter(function (x) { return x >= BIG_START; }).length;
        var z1 = f.filter(function (x) { return x <= ZONE1_END; }).length;
        var z2 = f.filter(function (x) { return x > ZONE1_END && x <= ZONE2_END; }).length;
        var z3 = f.filter(function (x) { return x > ZONE2_END; }).length;
        if (odd === 3 && big === 3 && z1 >= 1 && z2 >= 1 && z3 >= 1) {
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

  function evaluatePick(pick, target) {
    var hf = countMatch(pick.f, target[2]);
    var hb = countMatch(pick.b, target[3]);
    var lv = Shared.prizeLevelByHit(hf, hb);
    return { hf: hf, hb: hb, level: lv, money: Shared.prizeFixedMoney(lv, false) };
  }

  function zScore(p, p0, n) {
    if (!(n > 0)) return 0;
    var sd = Math.sqrt(p0 * (1 - p0) / n);
    return sd > 0 ? (p - p0) / sd : 0;
  }

  function backtest(rows, opts) {
    opts = opts || {};
    var K = opts.periods || 100;
    var trials = opts.trials || 3;
    var seed = opts.seed == null ? 20260101 : opts.seed;
    var minHistory = opts.minHistory == null ? 200 : opts.minHistory;
    var methods = opts.methods || ['ensemble', 'freq', 'recent', 'omit', 'follow', 'hotcold', 'sumrange'];
    var withSeg = !!opts.segments;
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
    for (t = 0; t < K && rows.length - t - 1 >= minHistory; t++) {
      var target = rows[t];
      var st = buildPredStats(rows.slice(t + 1));
      var segKey = withSeg ? (t < half ? 'recent' : 'early') : null;
      for (i = 0; i < methods.length; i++) {
        var mm = methods[i];
        var rng = Shared.mulberry32(seed + i * 7919);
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
        netExpect: a.money / a.t - 2,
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
        winRate: baseWin, avgPrize: basePrize, netExpect: basePrize - 2
      }
    };
    if (withSeg) out.segHalf = half;
    return out;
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
    movingAvg: movingAvg,
    mean: mean,
    median: median
  };
});
