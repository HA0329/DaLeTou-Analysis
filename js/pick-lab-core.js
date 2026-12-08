/*
 * PickLabCore — 选号玩法实验室的纯计算核心（浏览器 / Node 共用，零依赖）
 *
 * 玩法约定：
 *   - lucky：幸运号 / 胆码，每注必出；
 *   - drag：补齐号 / 拖码，只从里面补足剩余号码；
 *   - single：只生成 1 注，从 drag 里随机补足；
 *   - full：展开 lucky + drag 的全部组合（传统胆拖复式）；
 *   - sample：从候选空间抽 N 注，保证每注都含 lucky。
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
    (arr || []).forEach(function (v) {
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
        errors: ['当前组合共 ' + v.totalCombinations + ' 注，超过 ' + v.config.maxTickets + ' 注上限，请减少补齐号或改用「抽 N 注」'],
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
    if (mode === 'full') return expand(selection, config);
    if (mode === 'single') {
      options = options || {};
      options.count = 1;
      return sampleTickets(selection, config, options);
    }
    return sampleTickets(selection, config, options);
  }

  function summary(selection, config, mode, count) {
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
    generate: generate,
    summary: summary,
    frontScore: frontScore,
    pickFill: fillForZone
  };
});
