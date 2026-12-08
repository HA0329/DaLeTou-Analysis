/*
 * PickLabCore — 选号玩法实验室的纯计算核心（浏览器 / Node 共用，零依赖）
 *
 * 玩法约定：
 *   - lucky：胆码，每注必出；drag：拖码，只从里面补足剩余号码；
 *   - full：展开 lucky + drag 的全部胆拖组合；
 *   - compound：把 lucky + drag 合并成号码池，按普通复式展开全部组合；
 *   - budget：先按预算反推可买注数，再决定全复式或抽样；
 *   - single / sample：兼容旧接口的单注与抽样。
 *
 * 本文件不碰 DOM，方便 Node 测试与后续复用。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PickLabCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DEFAULT_PRICE = 2;
  var DEFAULT_MAX_TICKETS = 500;

  function toInt(v) {
    var n = Number(v);
    return isFinite(n) ? Math.floor(n) : NaN;
  }

  function unique(arr) {
    var seen = {}, out = [];
    (Array.isArray(arr) ? arr : []).forEach(function (v) {
      var n = toInt(v);
      if (isFinite(n) && !seen[n]) { seen[n] = true; out.push(n); }
    });
    return out;
  }

  function sorted(arr) {
    return unique(arr).sort(function (a, b) { return a - b; });
  }

  function comb(n, k) {
    n = toInt(n); k = toInt(k);
    if (n < 0 || k < 0 || k > n) return 0;
    if (k === 0 || k === n) return 1;
    k = Math.min(k, n - k);
    var r = 1;
    for (var i = 1; i <= k; i++) r = r * (n - k + i) / i;
    return Math.round(r);
  }

  function normalizeZone(zone, cfg) {
    zone = zone || {};
    return {
      lucky: sorted(zone.lucky),
      drag: sorted(zone.drag),
      label: cfg.label,
      key: cfg.key || 'front',
      max: toInt(cfg.max),
      need: toInt(cfg.need),
      bigThreshold: toInt(cfg.bigThreshold) || (Math.floor(toInt(cfg.max) / 2) + 1)
    };
  }

  function normalizeConfig(config) {
    config = config || {};
    var front = config.front || {};
    var back = config.back || {};
    return {
      front: {
        label: front.label || '前区', key: 'front', max: toInt(front.max), need: toInt(front.need),
        bigThreshold: toInt(front.bigThreshold) || (Math.floor(toInt(front.max) / 2) + 1)
      },
      back: {
        label: back.label || '后区', key: 'back', max: toInt(back.max), need: toInt(back.need),
        bigThreshold: toInt(back.bigThreshold) || (Math.floor(toInt(back.max) / 2) + 1)
      },
      price: Number(config.price) || DEFAULT_PRICE,
      maxTickets: toInt(config.maxTickets) || DEFAULT_MAX_TICKETS
    };
  }

  function checkZone(zone, cfg) {
    var z = normalizeZone(zone, cfg);
    var errors = [];
    var i;
    var rawLucky = zone && Array.isArray(zone.lucky) ? zone.lucky.length : 0;
    var rawDrag = zone && Array.isArray(zone.drag) ? zone.drag.length : 0;
    if (z.lucky.length !== rawLucky) {
      errors.push(z.label + '幸运号有重复号码');
    }
    if (z.drag.length !== rawDrag) {
      errors.push(z.label + '补齐号有重复号码');
    }
    for (i = 0; i < z.lucky.length; i++) {
      if (z.lucky[i] < 1 || z.lucky[i] > z.max) errors.push(z.label + '幸运号超出范围');
    }
    for (i = 0; i < z.drag.length; i++) {
      if (z.drag[i] < 1 || z.drag[i] > z.max) errors.push(z.label + '补齐号超出范围');
    }
    var overlap = z.lucky.filter(function (n) { return z.drag.indexOf(n) >= 0; });
    if (overlap.length) errors.push(z.label + '幸运号和补齐号不能重复');
    if (z.lucky.length > z.need) errors.push(z.label + '幸运号最多 ' + z.need + ' 个');
    var fillNeed = z.need - z.lucky.length;
    if (fillNeed < 0) fillNeed = 0;
    if (z.drag.length < fillNeed) {
      errors.push(z.label + '还需补 ' + fillNeed + ' 个号，当前补齐池只有 ' + z.drag.length + ' 个');
    }
    return {
      ok: errors.length === 0,
      errors: errors,
      lucky: z.lucky,
      drag: z.drag,
      fillNeed: fillNeed,
      combinations: errors.length ? 0 : comb(z.drag.length, fillNeed)
    };
  }

  function validate(selection, config) {
    var cfg = normalizeConfig(config);
    var front = checkZone(selection && selection.front, cfg.front);
    var back = checkZone(selection && selection.back, cfg.back);
    var errors = front.errors.concat(back.errors);
    var total = front.combinations && back.combinations ? front.combinations * back.combinations : 0;
    if (front.ok && back.ok && total < 1) errors.push('当前选择无法组成有效号码');
    return {
      ok: errors.length === 0,
      errors: errors,
      front: front,
      back: back,
      totalCombinations: total,
      config: cfg
    };
  }

  function checkPool(zone, cfg) {
    var z = normalizeZone(zone, cfg);
    var pool = sorted(z.lucky.concat(z.drag));
    var errors = [];
    for (var i = 0; i < pool.length; i++) {
      if (pool[i] < 1 || pool[i] > z.max) errors.push(z.label + '号码超出范围');
    }
    if (pool.length < z.need) {
      errors.push(z.label + '至少选 ' + z.need + ' 个号，当前 ' + pool.length + ' 个');
    }
    return {
      ok: errors.length === 0,
      errors: errors,
      pool: pool,
      combinations: errors.length ? 0 : comb(pool.length, z.need)
    };
  }

  // 普通复式：号码池里任选 need 个，所有组合都生成。
  // 与 validate() 的胆拖语义不同：没有“每注必出”的胆码。
  function compoundInfo(selection, config) {
    var cfg = normalizeConfig(config);
    var front = checkPool(selection && selection.front, cfg.front);
    var back = checkPool(selection && selection.back, cfg.back);
    var errors = front.errors.concat(back.errors);
    var total = front.combinations && back.combinations ? front.combinations * back.combinations : 0;
    if (front.ok && back.ok && total < 1) errors.push('当前号码池无法组成有效号码');
    return {
      ok: errors.length === 0,
      valid: errors.length === 0,
      errors: errors,
      front: front,
      back: back,
      totalCombinations: total,
      estimated: total,
      cost: total * cfg.price,
      tooMany: total > cfg.maxTickets,
      maxTickets: cfg.maxTickets,
      price: cfg.price,
      config: cfg
    };
  }

  function budgetInfo(selection, config, budget) {
    var info = compoundInfo(selection, config);
    var cfg = info.config;
    var amount = Number(budget);
    if (!isFinite(amount) || amount < 0) amount = 0;
    var maxNotes = Math.floor(amount / cfg.price);
    var capped = maxNotes > cfg.maxTickets || (maxNotes === cfg.maxTickets && info.totalCombinations > cfg.maxTickets);
    if (maxNotes > cfg.maxTickets) maxNotes = cfg.maxTickets;
    var errors = info.errors.slice();
    if (info.ok && maxNotes < 1) errors.push('预算至少 ' + cfg.price + ' 元');
    var valid = errors.length === 0;
    var estimated = valid ? Math.min(info.totalCombinations, maxNotes) : 0;
    var fullCost = info.totalCombinations * cfg.price;
    return {
      valid: valid,
      ok: valid,
      errors: errors,
      totalCombinations: info.totalCombinations,
      fullCost: fullCost,
      budget: amount,
      maxNotes: maxNotes,
      capped: capped,
      capLimited: info.totalCombinations > cfg.maxTickets,
      withinBudget: valid && fullCost <= amount,
      estimated: estimated,
      cost: estimated * cfg.price,
      maxTickets: cfg.maxTickets,
      price: cfg.price,
      front: info.front,
      back: info.back,
      config: cfg
    };
  }

  function combinations(arr, k) {
    var out = [];
    var n = arr.length;
    k = toInt(k);
    if (k < 0 || k > n) return out;
    if (k === 0) return [[]];
    var idx = [];
    for (var i = 0; i < k; i++) idx.push(i);
    while (true) {
      out.push(idx.map(function (j) { return arr[j]; }));
      var p = k - 1;
      while (p >= 0 && idx[p] === n - k + p) p--;
      if (p < 0) break;
      idx[p]++;
      for (var j = p + 1; j < k; j++) idx[j] = idx[j - 1] + 1;
    }
    return out;
  }

  function expand(selection, config) {
    var v = validate(selection, config);
    if (!v.ok) return { ok: false, errors: v.errors, tickets: [] };
    if (v.totalCombinations > v.config.maxTickets) {
      return {
        ok: false,
        errors: ['当前组合共 ' + v.totalCombinations + ' 注，超过 ' + v.config.maxTickets + ' 注上限，请减少号码或改用「预算选号」'],
        tickets: []
      };
    }
    var fCombos = combinations(v.front.drag, v.front.fillNeed);
    var bCombos = combinations(v.back.drag, v.back.fillNeed);
    var tickets = [];
    fCombos.forEach(function (fFill) {
      var f = sorted(v.front.lucky.concat(fFill));
      bCombos.forEach(function (bFill) {
        tickets.push({ f: f, b: sorted(v.back.lucky.concat(bFill)) });
      });
    });
    return {
      ok: true,
      errors: [],
      tickets: tickets,
      totalCombinations: v.totalCombinations,
      requested: v.totalCombinations,
      produced: tickets.length
    };
  }

  function expandCompound(selection, config) {
    var v = compoundInfo(selection, config);
    if (!v.ok) return { ok: false, errors: v.errors, tickets: [] };
    if (v.totalCombinations > v.maxTickets) {
      return {
        ok: false,
        errors: ['当前复式共 ' + v.totalCombinations + ' 注，超过 ' + v.maxTickets + ' 注上限；请减少号码，或改用「预算选号」'],
        tickets: []
      };
    }
    var fCombos = combinations(v.front.pool, v.config.front.need);
    var bCombos = combinations(v.back.pool, v.config.back.need);
    var tickets = [];
    fCombos.forEach(function (f) {
      bCombos.forEach(function (b) {
        tickets.push({ f: sorted(f), b: sorted(b) });
      });
    });
    return {
      ok: true,
      errors: [],
      tickets: tickets,
      totalCombinations: v.totalCombinations,
      requested: v.totalCombinations,
      produced: tickets.length,
      mode: 'compound'
    };
  }

  function weightOf(map, n) {
    if (!map) return 0;
    if (Array.isArray(map)) {
      for (var i = 0; i < map.length; i++) {
        if (toInt(map[i] && map[i].num) === n) return Number(map[i].count || map[i].curOmit || 0);
      }
      return 0;
    }
    return Number(map[n] || 0);
  }

  function weightedSample(pool, weightFn, k, rng) {
    var rest = pool.slice();
    var out = [];
    k = Math.min(toInt(k) || 0, rest.length);
    while (out.length < k && rest.length) {
      var weights = rest.map(function (n) { return Math.max(0, Number(weightFn(n)) || 0); });
      var total = weights.reduce(function (a, b) { return a + b; }, 0);
      var pick;
      if (total <= 0) {
        pick = Math.floor(rng() * rest.length);
      } else {
        var r = rng() * total;
        var acc = 0;
        pick = rest.length - 1;
        for (var i = 0; i < rest.length; i++) {
          acc += weights[i];
          if (r < acc) { pick = i; break; }
        }
      }
      out.push(rest[pick]);
      rest.splice(pick, 1);
    }
    return out.sort(function (a, b) { return a - b; });
  }

  function uniformSample(pool, k, rng) {
    return weightedSample(pool, function () { return 1; }, k, rng);
  }

  function frontScore(front, stats, cfg) {
    var need = cfg.need;
    var odd = front.filter(function (n) { return n % 2 === 1; }).length;
    var big = front.filter(function (n) { return n >= cfg.bigThreshold; }).length;
    var sum = front.reduce(function (a, n) { return a + n; }, 0);
    var span = front.length ? Math.max.apply(null, front) - Math.min.apply(null, front) : 0;
    var consecutive = 0;
    for (var i = 1; i < front.length; i++) if (front[i] - front[i - 1] === 1) consecutive++;
    var avg = Number(stats && stats[cfg.key + 'AvgSum']) || 0;
    var sumPenalty = avg ? Math.abs(sum - avg) / Math.max(12, avg * 0.16) : 0;
    return Math.abs(odd - need / 2) * 2 + Math.abs(big - need / 2) * 2 +
      sumPenalty + consecutive * 0.6 + Math.abs(span - need * 5) / 30;
  }

  function fillForZone(zone, cfg, strategy, stats, rng) {
    var k = zone.fillNeed;
    if (k <= 0) return [];
    if (strategy === 'hot') {
      var freq = stats && stats[cfg.key + 'Freq'];
      return weightedSample(zone.drag, function (n) { return weightOf(freq, n) + 0.5; }, k, rng);
    }
    if (strategy === 'omit') {
      var omit = stats && stats[cfg.key + 'Omit'];
      return weightedSample(zone.drag, function (n) { return weightOf(omit, n) + 1; }, k, rng);
    }
    if (strategy === 'balance') {
      var best = null, bestScore = Infinity;
      var attempts = 8;
      for (var i = 0; i < attempts; i++) {
        var cand = uniformSample(zone.drag, k, rng);
        var full = zone.lucky.concat(cand);
        var sc = frontScore(full, stats, cfg);
        if (sc < bestScore) { bestScore = sc; best = cand; }
      }
      return best || uniformSample(zone.drag, k, rng);
    }
    return uniformSample(zone.drag, k, rng);
  }

  function sampleCompound(selection, config, count, options) {
    options = options || {};
    var info = compoundInfo(selection, config);
    if (!info.ok) return { ok: false, errors: info.errors, tickets: [] };
    var cfg = info.config;
    var requested = Math.max(1, toInt(count) || 1);
    var target = Math.min(requested, info.totalCombinations, cfg.maxTickets);
    if (target >= info.totalCombinations) {
      var all = expandCompound(selection, config);
      if (!all.ok) return all;
      all.requested = requested;
      all.capped = requested > all.produced;
      all.mode = 'compound';
      return all;
    }
    var rng = typeof options.rng === 'function' ? options.rng : Math.random;
    var strategy = options.strategy || 'random';
    var seen = {};
    var tickets = [];
    var attempts = 0;
    var maxAttempts = Math.max(300, target * 120);
    while (tickets.length < target && attempts < maxAttempts) {
      attempts++;
      var f = fillForZone({ lucky: [], drag: info.front.pool, fillNeed: cfg.front.need }, cfg.front, strategy, options.stats, rng);
      var b = fillForZone({ lucky: [], drag: info.back.pool, fillNeed: cfg.back.need }, cfg.back, strategy, options.stats, rng);
      var key = f.join(',') + '|' + b.join(',');
      if (seen[key]) continue;
      seen[key] = true;
      tickets.push({ f: sorted(f), b: sorted(b) });
    }
    return {
      ok: true,
      errors: [],
      tickets: tickets,
      totalCombinations: info.totalCombinations,
      requested: requested,
      produced: tickets.length,
      capped: tickets.length < requested,
      mode: 'compound'
    };
  }

  function generateBudget(selection, config, options) {
    options = options || {};
    var info = budgetInfo(selection, config, options.budget);
    if (!info.valid) return { ok: false, errors: info.errors, tickets: [], mode: 'budget' };
    var res;
    if (info.withinBudget && !info.capLimited) {
      res = expandCompound(selection, config);
    } else {
      res = sampleCompound(selection, config, info.maxNotes, options);
    }
    if (!res.ok) return res;
    res.mode = 'budget';
    res.budget = info.budget;
    res.maxNotes = info.maxNotes;
    res.fullCost = info.fullCost;
    res.withinBudget = info.withinBudget;
    res.capLimited = info.capLimited;
    res.capped = res.capped || info.capped || res.produced < res.requested;
    return res;
  }

  function sampleTickets(selection, config, options) {
    options = options || {};
    var v = validate(selection, config);
    if (!v.ok) return { ok: false, errors: v.errors, tickets: [] };
    var cfg = v.config;
    var requested = Math.max(1, toInt(options.count) || 1);
    var target = Math.min(requested, v.totalCombinations, cfg.maxTickets);
    if (target >= v.totalCombinations) {
      var all = expand(selection, config);
      if (!all.ok) return all;
      all.requested = requested;
      all.capped = requested > all.produced;
      all.mode = 'sample';
      return all;
    }
    var rng = typeof options.rng === 'function' ? options.rng : Math.random;
    var strategy = options.strategy || 'random';
    var seen = {};
    var tickets = [];
    var attempts = 0;
    var maxAttempts = Math.max(200, target * 80);
    while (tickets.length < target && attempts < maxAttempts) {
      attempts++;
      var fFill = fillForZone(v.front, cfg.front, strategy, options.stats, rng);
      var bFill = fillForZone(v.back, cfg.back, strategy, options.stats, rng);
      var f = sorted(v.front.lucky.concat(fFill));
      var b = sorted(v.back.lucky.concat(bFill));
      var key = f.join(',') + '|' + b.join(',');
      if (seen[key]) continue;
      seen[key] = true;
      tickets.push({ f: f, b: b });
    }
    return {
      ok: true,
      errors: [],
      tickets: tickets,
      totalCombinations: v.totalCombinations,
      requested: requested,
      produced: tickets.length,
      capped: tickets.length < requested,
      mode: 'sample'
    };
  }

  function generate(selection, config, mode, options) {
    if (mode === 'compound') return expandCompound(selection, config);
    if (mode === 'budget') return generateBudget(selection, config, options);
    if (mode === 'full') return expand(selection, config);
    if (mode === 'single') {
      options = options || {};
      options.count = 1;
      return sampleTickets(selection, config, options);
    }
    return sampleTickets(selection, config, options);
  }

  function summary(selection, config, mode, count) {
    if (mode === 'compound') return compoundInfo(selection, config);
    if (mode === 'budget') return budgetInfo(selection, config, count);
    var v = validate(selection, config);
    var estimated = 0;
    if (v.ok) {
      if (mode === 'full') estimated = v.totalCombinations;
      else if (mode === 'single') estimated = 1;
      else estimated = Math.min(Math.max(1, toInt(count) || 1), v.totalCombinations, v.config.maxTickets);
    }
    return {
      valid: v.ok,
      errors: v.errors,
      totalCombinations: v.totalCombinations,
      estimated: estimated,
      cost: estimated * v.config.price,
      tooMany: mode === 'full' && v.totalCombinations > v.config.maxTickets,
      maxTickets: v.config.maxTickets,
      price: v.config.price,
      front: v.front,
      back: v.back
    };
  }


  // ── 固定号 + 随机补号（v2） ──────────────────────────────────────────────
  // 设计目标：用户只选“固定号”，再填“随机补几个”，生成一张复式/胆拖号码，
  // 并直接给出注数和金额；不再把整张复式拆成几百行逐注展示。
  function choiceZone(zone, cfg) {
    var raw = zone || {};
    var rawFixed = Array.isArray(raw.fixed) ? raw.fixed.length : 0;
    var rawFill = raw.fill;
    var fill = toInt(rawFill);
    if (!isFinite(fill)) fill = 0;
    return {
      fixed: sorted(raw.fixed),
      fill: fill,
      rawFixed: rawFixed,
      rawFill: rawFill,
      label: cfg.label,
      key: cfg.key,
      max: toInt(cfg.max),
      need: toInt(cfg.need),
      bigThreshold: cfg.bigThreshold
    };
  }

  function choiceNotes(kind, fixedFront, fixedBack, fillFront, fillBack, cfg) {
    if (kind === 'dantuo') {
      return comb(fillFront, cfg.front.need - fixedFront.length) *
        comb(fillBack, cfg.back.need - fixedBack.length);
    }
    return comb(fixedFront.length + fillFront, cfg.front.need) *
      comb(fixedBack.length + fillBack, cfg.back.need);
  }

  function validateChoiceZone(z, cfg, kind) {
    var errors = [];
    var i;
    if (z.fixed.length !== z.rawFixed) errors.push(z.label + '固定号有重复号码');
    for (i = 0; i < z.fixed.length; i++) {
      if (z.fixed[i] < 1 || z.fixed[i] > z.max) errors.push(z.label + '固定号超出范围');
    }
    if (z.fill < 0) errors.push(z.label + '补号数量不能为负数');
    var maxFill = z.max - z.fixed.length;
    if (maxFill < 0) maxFill = 0;
    if (kind === 'dantuo' && z.fixed.length >= z.need) maxFill = 0;
    if (z.fill > maxFill) errors.push(z.label + '最多还能补 ' + maxFill + ' 个号');
    if (kind === 'dantuo' && z.fixed.length > z.need) {
      errors.push(z.label + '胆码最多 ' + z.need + ' 个');
    }
    return { errors: errors, maxFill: maxFill };
  }

  /**
   * 只做方案计算，不随机。返回固定号、补号数量、总号码、注数、金额。
   * kind: compound / dantuo / budget
   * selection: { front: { fixed: [], fill: 4 }, back: { fixed: [], fill: 2 } }
   * options: { budget: 20 }
   */
  function planChoice(kind, selection, config, options) {
    kind = kind === 'dantuo' ? 'dantuo' : kind === 'budget' ? 'budget' : 'compound';
    var baseKind = kind === 'dantuo' ? 'dantuo' : 'compound';
    var cfg = normalizeConfig(config);
    var f = choiceZone(selection && selection.front, cfg.front);
    var b = choiceZone(selection && selection.back, cfg.back);
    var fv = validateChoiceZone(f, cfg.front, baseKind);
    var bv = validateChoiceZone(b, cfg.back, baseKind);
    var errors = fv.errors.concat(bv.errors);
    var maxFillF = fv.maxFill;
    var maxFillB = bv.maxFill;
    var minFillF = Math.max(0, cfg.front.need - f.fixed.length);
    var minFillB = Math.max(0, cfg.back.need - b.fixed.length);
    if (minFillF > maxFillF) errors.push(cfg.front.label + '固定号太多，已没有空间补到 ' + cfg.front.need + ' 个');
    if (minFillB > maxFillB) errors.push(cfg.back.label + '固定号太多，已没有空间补到 ' + cfg.back.need + ' 个');

    var requested = { front: f.fill, back: b.fill };
    var fill = { front: f.fill, back: b.fill };
    var desired = null;
    var capped = false;
    var budget = null;

    if (kind !== 'budget') {
      if (f.fill < minFillF && fv.errors.length === 0) {
        errors.push(cfg.front.label + '固定 ' + f.fixed.length + ' 个，还需随机补 ' + minFillF + ' 个');
      }
      if (b.fill < minFillB && bv.errors.length === 0) {
        errors.push(cfg.back.label + '固定 ' + b.fixed.length + ' 个，还需随机补 ' + minFillB + ' 个');
      }
    } else {
      budget = Number(options && options.budget);
      if (!isFinite(budget) || budget < 0) budget = 0;
      if (budget < cfg.price) errors.push('预算至少 ' + cfg.price + ' 元');
      // 预算模式把“想补几个”当作上限；少于最低要求时自动补到最低。
      var desiredF = Math.max(f.fill, minFillF);
      var desiredB = Math.max(b.fill, minFillB);
      desired = {
        front: desiredF,
        back: desiredB,
        notes: choiceNotes('compound', f.fixed, b.fixed, desiredF, desiredB, cfg),
        cost: choiceNotes('compound', f.fixed, b.fixed, desiredF, desiredB, cfg) * cfg.price
      };
      var best = null;
      if (errors.length === 0 && desiredF <= maxFillF && desiredB <= maxFillB) {
        for (var ff = minFillF; ff <= desiredF; ff++) {
          for (var bb = minFillB; bb <= desiredB; bb++) {
            var n = choiceNotes('compound', f.fixed, b.fixed, ff, bb, cfg);
            if (n < 1 || n > cfg.maxTickets) continue;
            var c = n * cfg.price;
            if (c > budget) continue;
            var shortfall = (desiredF - ff) + (desiredB - bb);
            if (!best ||
              shortfall < best.shortfall ||
              (shortfall === best.shortfall && n > best.notes) ||
              (shortfall === best.shortfall && n === best.notes && (ff + bb) > (best.fill.front + best.fill.back))) {
              best = { fill: { front: ff, back: bb }, notes: n, cost: c, shortfall: shortfall };
            }
          }
        }
      }
      if (best) {
        fill = best.fill;
        capped = desiredF !== fill.front || desiredB !== fill.back;
      } else if (errors.length === 0) {
        var minNotes = choiceNotes('compound', f.fixed, b.fixed, minFillF, minFillB, cfg);
        var minCost = minNotes * cfg.price;
        if (minNotes > cfg.maxTickets) {
          errors.push('最少组合已超过单次 ' + cfg.maxTickets + ' 注上限');
        } else if (minCost > budget) {
          errors.push('预算不足：最少补到 ' + (f.fixed.length + minFillF) + '+' + (b.fixed.length + minFillB) + ' 需要 ' + minCost + ' 元');
        } else {
          errors.push('当前条件下预算内无法生成，请增加预算或减少固定号');
        }
      }
    }

    var totalF = f.fixed.length + fill.front;
    var totalB = b.fixed.length + fill.back;
    var notes = 0;
    if (errors.length === 0) {
      notes = choiceNotes(baseKind, f.fixed, b.fixed, fill.front, fill.back, cfg);
      if (notes < 1) errors.push('当前固定号和补号无法组成有效号码');
      if (notes > cfg.maxTickets) errors.push('当前组合共 ' + notes + ' 注，超过 ' + cfg.maxTickets + ' 注上限');
    }
    var frontZone = {
      label: cfg.front.label, need: cfg.front.need, max: cfg.front.max,
      fixed: f.fixed, fill: fill.front, total: totalF,
      notes: baseKind === 'dantuo'
        ? comb(fill.front, cfg.front.need - f.fixed.length)
        : comb(totalF, cfg.front.need)
    };
    var backZone = {
      label: cfg.back.label, need: cfg.back.need, max: cfg.back.max,
      fixed: b.fixed, fill: fill.back, total: totalB,
      notes: baseKind === 'dantuo'
        ? comb(fill.back, cfg.back.need - b.fixed.length)
        : comb(totalB, cfg.back.need)
    };
    var valid = errors.length === 0;
    return {
      valid: valid, ok: valid, errors: errors.length ? errors : [],
      kind: kind, baseKind: baseKind,
      fixed: { front: f.fixed, back: b.fixed },
      fill: fill, requestedFill: requested, desired: desired,
      front: frontZone, back: backZone,
      totalFront: totalF, totalBack: totalB,
      notes: valid ? notes : 0,
      cost: valid ? notes * cfg.price : 0,
      price: cfg.price, maxTickets: cfg.maxTickets,
      budget: budget, capped: capped,
      config: cfg
    };
  }

  function availableNumbers(max, fixed) {
    var out = [];
    for (var n = 1; n <= max; n++) {
      if (fixed.indexOf(n) < 0) out.push(n);
    }
    return out;
  }

  /**
   * 按方案随机补号，返回一张复式/胆拖号码 + 展开注（供复制/对照）。
   */
  function generateChoice(kind, selection, config, options) {
    options = options || {};
    var plan = planChoice(kind, selection, config, options);
    if (!plan.valid) return { ok: false, errors: plan.errors, tickets: [], plan: plan, mode: kind };
    var cfg = plan.config;
    var rng = typeof options.rng === 'function' ? options.rng : Math.random;
    var strategy = options.strategy || 'random';
    var stats = options.stats || {};
    var fixedF = plan.fixed.front;
    var fixedB = plan.fixed.back;
    var availF = availableNumbers(cfg.front.max, fixedF);
    var availB = availableNumbers(cfg.back.max, fixedB);
    var fillF = fillForZone(
      { lucky: fixedF, drag: availF, fillNeed: plan.fill.front },
      cfg.front, strategy, stats, rng
    );
    var fillB = fillForZone(
      { lucky: fixedB, drag: availB, fillNeed: plan.fill.back },
      cfg.back, strategy, stats, rng
    );
    if (fillF.length !== plan.fill.front || fillB.length !== plan.fill.back) {
      return { ok: false, errors: ['随机补号数量不足，请减少补号数量'], tickets: [], plan: plan, mode: kind };
    }
    var front = sorted(fixedF.concat(fillF));
    var back = sorted(fixedB.concat(fillB));
    var fParts, bParts;
    if (plan.baseKind === 'dantuo') {
      fParts = combinations(fillF, cfg.front.need - fixedF.length);
      bParts = combinations(fillB, cfg.back.need - fixedB.length);
    } else {
      fParts = combinations(front, cfg.front.need);
      bParts = combinations(back, cfg.back.need);
    }
    var tickets = [];
    fParts.forEach(function (fPart) {
      bParts.forEach(function (bPart) {
        var f = plan.baseKind === 'dantuo' ? sorted(fixedF.concat(fPart)) : sorted(fPart);
        var b = plan.baseKind === 'dantuo' ? sorted(fixedB.concat(bPart)) : sorted(bPart);
        tickets.push({ f: f, b: b });
      });
    });
    if (tickets.length !== plan.notes) {
      return { ok: false, errors: ['组合数校验失败，请重试'], tickets: [], plan: plan, mode: kind };
    }
    return {
      ok: true, errors: [], mode: plan.kind,
      tickets: tickets, plan: plan,
      set: {
        front: front, back: back,
        fixed: { front: fixedF, back: fixedB },
        fill: { front: fillF, back: fillB },
        drag: { front: plan.baseKind === 'dantuo' ? fillF : [], back: plan.baseKind === 'dantuo' ? fillB : [] }
      },
      totalCombinations: plan.notes,
      requested: plan.notes,
      produced: tickets.length,
      cost: plan.cost,
      capped: plan.capped
    };
  }

  return {
    DEFAULT_PRICE: DEFAULT_PRICE,
    DEFAULT_MAX_TICKETS: DEFAULT_MAX_TICKETS,
    comb: comb,
    unique: unique,
    sorted: sorted,
    validate: validate,
    combinations: combinations,
    expand: expand,
    sampleTickets: sampleTickets,
    compoundInfo: compoundInfo,
    budgetInfo: budgetInfo,
    expandCompound: expandCompound,
    sampleCompound: sampleCompound,
    generateBudget: generateBudget,
    generate: generate,
    summary: summary,
    frontScore: frontScore,
    pickFill: fillForZone,
    planChoice: planChoice,
    generateChoice: generateChoice
  };
});
