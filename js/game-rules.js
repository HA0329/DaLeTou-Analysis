/*
 * GameRules — 双彩种规则的唯一事实源（浏览器 / Node 共用，零依赖）
 *
 * 大乐透、双色球所有「规则性」常量都集中在这里：区大小、单注个数、复式上限、
 * 价格、开奖时间、奖级映射与奖金表、特殊条款（8 亿升级档 / 福运奖）、
 * 和值分区、预测策略参数、数据文件格式等。
 *
 * 其它模块一律从这里取值，不允许再写 35 / 12 / 18 / 1190 / 2 元 之类的字面量：
 *   - js/game-shared.js  → 由规则生成 Shared 工具（dlt-shared.js / ssq-shared.js 为薄包装）
 *   - js/game-core.js    → 由规则生成统计 / 预测 / 回测引擎（dlt-core.js / ssq-core.js 为薄包装）
 *   - js/game-check.js   → 由规则生成中奖判定与页面渲染
 *   - js/game-share.js   → 由规则生成分享图
 *   - js/game-app.js     → 通用页面引擎
 *   - js/pick-lab*.js    → 选号实验室
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GameRules = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  // 大乐透：前区 35 选 5，后区 12 选 2；每周一 / 三 / 六 21:25 开奖；每注 2 元。
  var DLT = {
    id: 'dlt',
    weekdays: WEEKDAYS,
    name: '大乐透',
    fullName: '超级大乐透',
    front: { label: '前区', max: 35, pick: 5, maxPick: 12, bigThreshold: 18 },
    back: { label: '后区', max: 12, pick: 2, maxPick: 6, bigThreshold: 6 },
    price: 2,
    maxTickets: 2000,
    budget: { min: 2, max: 10000, defaultValue: 20 },
    issueDigits: 5,
    globals: { currentRows: 'DLT_CURRENT_ROWS' },
    appendToggleId: 'ckAppend',
    draw: { weekdays: [1, 3, 6], hour: 21, minute: 25 },
    // 2026 新规：9 奖级 → 7 奖级；奖池 ≥ 8 亿时三至七等奖按升级档兑付
    newRuleDate: '2026-02-02',
    upgradePool: 800000000,
    fuyun: null,
    // 数据体检结论：2007–2013 早期两段（07001–10100、10101–13139）号码分布卡方显著偏离随机模型（p<0.001），
    // 统计范围可选用「该日期之后」剔除早期数据；双色球无此问题（null）
    dataAudit: { startAfter: '2013-11-27' },
    prize: {
      prefix: {
        '5+2': 1, '5+1': 2, '5+0': 3, '4+2': 3, '4+1': 4, '4+0': 5,
        '3+2': 5, '3+1': 6, '2+2': 6, '3+0': 7, '1+2': 7, '2+1': 7, '0+2': 7
      },
      base: { 3: 5000, 4: 300, 5: 150, 6: 15, 7: 5 },
      up: { 3: 6666, 4: 380, 5: 200, 6: 18, 7: 7 },
      name: { 1: '一等奖', 2: '二等奖', 3: '三等奖', 4: '四等奖', 5: '五等奖', 6: '六等奖', 7: '七等奖' },
      cond: { 1: '5+2', 2: '5+1', 3: '5+0 / 4+2', 4: '4+1', 5: '4+0 / 3+2', 6: '3+1 / 2+2', 7: '3+0 / 1+2 / 2+1 / 0+2' },
      fixedFrom: 3
    },
    // 开奖公告统计：保留全部奖级名称（含旧规则 9 奖级），并统计新规 / 升级档期数
    prizeStats: { nameFilter: null, upgradeTracking: true },
    sumBands: [[15, 60], [61, 85], [86, 110], [111, 135], [136, 165]],
    pred: {
      descs: {
        ensemble: '综合「频次」「近 50 期热度」「遗漏回补」「转移跟随」四项评分的排名分等权平均，再按分数加权抽取 5 注。',
        freq: '按全部历史开奖的出现频率加权抽取，历史越常出的号码越容易被选中。',
        recent: '只看最近 50 期的出现频率，捕捉近期热号趋势（比全量频次更敏感）。',
        omit: '当前遗漏期数 ÷ 平均遗漏期数越大优先级越高，押注长期未出号码的「回补」。',
        follow: '以上一期开出的 5+2 个号码为种子，统计历史上这些号码开出后「下一期」的跟随出现概率，按概率加权。',
        hotcold: '每注前区 2 热 + 2 冷 + 1 中、后区 1 热 + 1 冷（热 = 频次 TOP8，冷 = 频次 BOTTOM8）。',
        sumrange: '前区和值约束在历史最密集区间（众数 ±12），并兼顾奇偶 2:3 / 3:2、大小均衡、三区至少各 1 个。'
      },
      hotCold: {
        front: { hotTop: 8, hotPick: 2, coldPick: 2, midPick: 1 },
        back: { hotTop: 4, hotPick: 1, coldPick: 1, midPick: 0 }
      },
      sumRange: { oddMin: 2, oddMax: 3, bigMin: 2, bigMax: 3, zoneMins: [1, 0, 1], tries: 4000 },
      // 模拟选号「均衡」策略：奇偶 / 大小个数区间 + 和值允许偏离均值的幅度
      balance: { oddMin: 2, oddMax: 3, bigMin: 2, bigMax: 3, sumDelta: 20 }
    },
    share: {
      title: '大乐透历史开奖数据分析', sub: 'SUPER LOTTO · 历史开奖数据',
      logoChar: '7', logoRatio: 0.98, cardValueFont: 38,
      main: { r: 42, gap: 96, plusFont: 44, plusDx: 52, plusDy: 14, backDx: 108, backGap: 92 },
      top: { r: 25, gap: 62, barX: 506, barFont: 28, barDy: 10, backX: 560 },
      other: { r: 19, x0: 150, gap: 48, plusFont: 22, plusDy: 6, backX: 456, backGap: 48 }
    },
    dataFile: {
      name: 'data.js',
      rowsVar: 'RAW_DATA',
      metaVar: 'DATA_META',
      title: '大乐透历史开奖数据',
      sourceKind: '中国体育彩票官网',
      formatNote: '格式 v3：RAW_DATA + DATA_META',
      rowNote: '每期为 [期号, 开奖日期, 前区[5], 后区[2], 奖池, 销量, 开奖公告[[奖级,注数,单注奖金],...]]',
      metaVersion: 3,
      defaultSource: 'sporttery',
      defaultSourceName: '中国体育彩票官网',
      hasDetailFrom: false,
      sportteryToRow: true
    }
  };

  // 双色球：红球 33 选 6，蓝球 16 选 1；每周二 / 四 / 日 21:15 开奖；每注 2 元。
  var SSQ = {
    id: 'ssq',
    weekdays: WEEKDAYS,
    name: '双色球',
    fullName: '双色球',
    front: { label: '红球', max: 33, pick: 6, maxPick: 20, bigThreshold: 17 },
    back: { label: '蓝球', max: 16, pick: 1, maxPick: 16, bigThreshold: 9 },
    price: 2,
    maxTickets: 2000,
    budget: { min: 2, max: 10000, defaultValue: 20 },
    issueDigits: 7,
    globals: { currentRows: 'SSQ_CURRENT_ROWS' },
    appendToggleId: null,
    draw: { weekdays: [0, 2, 4], hour: 21, minute: 15 },
    newRuleDate: null,
    upgradePool: null,
    dataAudit: null,
    // 特别规定期间的福运奖：奖池 ≥15 亿时启动，3+0 单注 5 元，开奖后奖池 <3 亿停止；
    // 当期是否执行以开奖公告是否列出「福运奖」为准
    fuyun: { level: 7, name: '福运奖', cond: '3+0', base: 5, start: 1500000000, stop: 300000000 },
    prize: {
      prefix: {
        '6+1': 1, '6+0': 2, '5+1': 3, '5+0': 4, '4+1': 4,
        '4+0': 5, '3+1': 5, '2+1': 6, '1+1': 6, '0+1': 6
      },
      base: { 3: 3000, 4: 200, 5: 10, 6: 5 },
      up: null,
      name: { 1: '一等奖', 2: '二等奖', 3: '三等奖', 4: '四等奖', 5: '五等奖', 6: '六等奖' },
      cond: { 1: '6+1', 2: '6+0', 3: '5+1', 4: '5+0 / 4+1', 5: '4+0 / 3+1', 6: '2+1 / 1+1 / 0+1' },
      fixedFrom: 3
    },
    // 只聚合常规 6 个奖级；福运奖 / 派奖特别奖 / 翻番奖单独显示在开奖公告里
    prizeStats: { nameFilter: /^[一二三四五六]等奖$/, upgradeTracking: false },
    sumBands: [[21, 54], [55, 88], [89, 122], [123, 156], [157, 183]],
    pred: {
      descs: {
        ensemble: '综合「频次」「近 50 期热度」「遗漏回补」「转移跟随」四项评分，等权平均后按分数加权抽取 5 注。',
        freq: '按全部历史开奖的出现频率加权抽取，历史越常出的号码越容易被选中。',
        recent: '只看最近 50 期的出现频率，捕捉近期热号趋势。',
        omit: '当前遗漏期数 ÷ 平均遗漏期数越大优先级越高，押注长期未出号码的「回补」。',
        follow: '以上一期开出的 6+1 个号码为种子，统计这些号码开出后下一期的跟随概率。',
        hotcold: '每注红球 3 热 + 3 冷（热 = 频次 TOP10，冷 = 频次 BOTTOM10），蓝球按冷热均衡抽取。',
        sumrange: '红球和值约束在历史最密集区间（众数 ±12），并兼顾奇偶 3:3、大小 3:3、三区至少各 1 个。'
      },
      hotCold: {
        front: { hotTop: 10, hotPick: 3, coldPick: 3, midPick: 0 },
        back: { hotTop: 8, hotPick: 1, coldPick: 0, midPick: 0 }
      },
      sumRange: { oddMin: 3, oddMax: 3, bigMin: 3, bigMax: 3, zoneMins: [1, 1, 1], tries: 5000 },
      balance: { oddMin: 3, oddMax: 3, bigMin: 3, bigMax: 3, sumDelta: 25 }
    },
    share: {
      title: '双色球历史开奖数据分析', sub: 'DOUBLE COLOR BALL · 历史开奖数据',
      logoChar: '双', logoRatio: 0.95, cardValueFont: 36,
      main: { r: 34, gap: 78, plusFont: 40, plusDx: 44, plusDy: 12, backDx: 98, backGap: 78 },
      top: { r: 23, gap: 58, barX: 486, barFont: 26, barDy: 9, backX: 540 },
      other: { r: 17, x0: 146, gap: 42, plusFont: 20, plusDy: 5, backX: 454, backGap: 42 }
    },
    dataFile: {
      name: 'ssq-data.js',
      rowsVar: 'SSQ_RAW_DATA',
      metaVar: 'SSQ_DATA_META',
      title: '双色球历史开奖数据',
      sourceKind: '新浪彩票',
      formatNote: '格式：SSQ_RAW_DATA + SSQ_DATA_META',
      rowNote: '每期为 [期号, 开奖日期, 红球[6], 蓝球[1], 奖池, 销量, 开奖公告[[奖级,注数,单注奖金],...]]',
      metaVersion: 1,
      defaultSource: 'sina',
      defaultSourceName: '新浪彩票',
      hasDetailFrom: true,
      sportteryToRow: false
    }
  };

  var GAMES = { dlt: DLT, ssq: SSQ };

  // 常用派生量（两彩种共用同一公式，避免各写一份）
  function zoneBounds(game) {
    var max = game.front.max;
    var z1 = Math.ceil(max / 3);
    return { zone1End: z1, zone2End: z1 * 2, bigStart: Math.floor(max / 2) + 1 };
  }

  function sumRange(game) {
    var p = game.front.pick, m = game.front.max;
    var min = 0, max = 0;
    for (var i = 1; i <= p; i++) { min += i; max += m - p + i; }
    return { min: min, max: max };
  }

  return {
    WEEKDAYS: WEEKDAYS,
    GAMES: GAMES,
    DLT: DLT,
    SSQ: SSQ,
    zoneBounds: zoneBounds,
    sumRange: sumRange
  };
});