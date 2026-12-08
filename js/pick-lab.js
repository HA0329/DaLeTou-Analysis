/*
 * PickLab — 选号玩法实验室 UI（大乐透 / 双色球共用，零依赖）
 *
 * 三种买法，先说清楚再选号：
 *   - 复式全组合：号码池里所有号码都参与，生成全部组合（普通复式）；
 *   - 胆拖复式：胆码每注必出，拖码只补剩余位置；
 *   - 预算选号：先选号码池，再按预算反推最多能买几注，超出全复式时自动抽样。
 */
(function (root) {
  'use strict';

  var Core = root.PickLabCore;

  function pad2(n) { return n < 10 ? '0' + n : String(n); }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function ball(n, cls) {
    return '<span class="ball ' + cls + ' sm">' + pad2(n) + '</span>';
  }

  function frontMeta(f, bigThreshold) {
    var sum = f.reduce(function (a, n) { return a + n; }, 0);
    var odd = f.filter(function (n) { return n % 2 === 1; }).length;
    var big = f.filter(function (n) { return n >= (bigThreshold || 18); }).length;
    var span = f.length ? Math.max.apply(null, f) - Math.min.apply(null, f) : 0;
    return '和值' + sum + ' · 奇' + odd + '偶' + (f.length - odd) + ' · 大' + big + '小' + (f.length - big) + ' · 跨度' + span;
  }

  function byAction(el, action) {
    return el && el.getAttribute && el.getAttribute('data-action') === action ? el : null;
  }

  function closestAction(el, rootEl, action) {
    while (el && el !== rootEl) {
      if (byAction(el, action)) return el;
      el = el.parentNode;
    }
    return null;
  }

  function create(opts) {
    opts = opts || {};
    var rootEl = opts.root;
    if (!rootEl) throw new Error('PickLab 缺少 root');
    if (!Core) throw new Error('PickLabCore 未加载');
    var cfg = opts.config || {};
    var frontCfg = cfg.front || {};
    var backCfg = cfg.back || {};
    var price = Number(cfg.price) || 2;
    var fNeed = Number(frontCfg.need) || 0;
    var bNeed = Number(backCfg.need) || 0;
    var fLabel = frontCfg.label || '前区';
    var bLabel = backCfg.label || '后区';
    var exampleNotes = Core.comb(8, fNeed) * Core.comb(4, bNeed);
    var exampleCost = exampleNotes * price;

    // 页面 HTML 里的旧说明也同步成新买法，避免脚本与文案不一致。
    (function syncPageHint() {
      if (typeof document === 'undefined') return;
      var hint = document.querySelector('#pick .hint');
      if (hint) {
        hint.textContent = '复式 = 选中号码全部参与组合（例：' + fLabel + ' 8 个 + ' + bLabel + ' 4 个 = ' + exampleNotes + ' 注）；胆拖 = 胆码每注必出、拖码补位；预算 = 按金额反推注数。所有玩法仅为模拟娱乐，不提高单注中奖概率。';
      }
    })();

    var state = {
      mode: 'compound',
      budget: 20,
      strategy: 'random',
      pool: { front: [], back: [] },
      dantuo: {
        front: { lucky: [], drag: [] },
        back: { lucky: [], drag: [] }
      },
      paint: { front: 'lucky', back: 'lucky' },
      last: null
    };

    function zoneCfg(zone) {
      return zone === 'front' ? frontCfg : backCfg;
    }

    function zoneLabel(zone) {
      return zoneCfg(zone).label || (zone === 'front' ? '前区' : '后区');
    }

    function needOf(zone) {
      return Number(zoneCfg(zone).need) || 0;
    }

    function maxOf(zone) {
      return Number(zoneCfg(zone).max) || 0;
    }

    function includes(arr, n) { return arr.indexOf(n) >= 0; }

    function clearLast() {
      state.last = null;
    }

    function selectionForMode() {
      if (state.mode === 'dantuo') return state.dantuo;
      return {
        front: { lucky: [], drag: state.pool.front.slice() },
        back: { lucky: [], drag: state.pool.back.slice() }
      };
    }

    function infoForMode() {
      if (state.mode === 'compound') return Core.compoundInfo(selectionForMode(), cfg);
      if (state.mode === 'budget') return Core.budgetInfo(selectionForMode(), cfg, state.budget);
      return Core.summary(selectionForMode(), cfg, 'full');
    }

    function modeLabel(mode) {
      return { compound: '复式全组合', dantuo: '胆拖复式', budget: '预算选号' }[mode] || mode;
    }

    function strategyLabel(strategy) {
      return { random: '随机', hot: '热号', omit: '遗漏', balance: '均衡' }[strategy] || strategy;
    }

    function hintForMode() {
      if (state.mode === 'compound') return '所有选中的号码都进入号码池，按全部组合生成；例：' + fLabel + ' 8 个 + ' + bLabel + ' 4 个 = ' + exampleNotes + ' 注。';
      if (state.mode === 'dantuo') return '胆码（固定号）每注必出，拖码只补剩余位置；例：' + fLabel + '胆 3 + 拖 5，' + bLabel + '胆 ' + bNeed + ' → 10 注。';
      return '先选号码池，再填预算；按 ' + price + ' 元/注反推注数。例：全复式 ' + exampleNotes + ' 注 ' + exampleCost + ' 元，预算 20 元 → 10 注。';
    }

    function headline(info) {
      if (!info.valid) return '未完成';
      if (state.mode === 'budget') return '可生成 ' + info.estimated + ' 注 · ' + info.cost + ' 元';
      return '预计 ' + info.estimated + ' 注 · ' + info.cost + ' 元';
    }

    function formulaText(info) {
      if (state.mode === 'dantuo') {
        var f = info.front, b = info.back;
        return '前区 胆码 ' + f.lucky.length + ' + 拖码 ' + f.drag.length + ' → C(' + f.drag.length + ',' + f.fillNeed + ')=' + f.combinations +
          '；后区 胆码 ' + b.lucky.length + ' + 拖码 ' + b.drag.length + ' → C(' + b.drag.length + ',' + b.fillNeed + ')=' + b.combinations +
          '；共 ' + info.totalCombinations + ' 注。';
      }
      if (!info.front || !info.back) return '';
      return '前区 ' + info.front.pool.length + ' 选 ' + needOf('front') + ' × 后区 ' + info.back.pool.length + ' 选 ' + needOf('back') +
        ' = ' + info.totalCombinations + ' 注。';
    }

    function summaryText(info) {
      var lines = [];
      if (!info.valid) {
        (info.errors || ['请先选号']).forEach(function (e) { lines.push(e); });
        return lines;
      }
      lines.push(formulaText(info));
      if (state.mode === 'budget') {
        lines.push('预算 ' + info.budget + ' 元 → 最多 ' + info.maxNotes + ' 注（' + price + ' 元/注）。');
        if (info.withinBudget && !info.capLimited) lines.push('全复式 ' + info.totalCombinations + ' 注 · ' + info.fullCost + ' 元，预算内全部生成。');
        else if (info.withinBudget && info.capLimited) lines.push('全复式 ' + info.totalCombinations + ' 注 · ' + info.fullCost + ' 元；预算足够，但单次最多 ' + info.maxTickets + ' 注，将按上限生成。');
        else lines.push('全复式 ' + info.totalCombinations + ' 注 · ' + info.fullCost + ' 元，超出预算，将抽 ' + info.estimated + ' 注。');
        if (info.capped && !info.withinBudget) lines.push('单次最多生成 ' + info.maxTickets + ' 注，已按上限截断。');
      } else {
        lines.push('预计 ' + info.estimated + ' 注 · ' + info.cost + ' 元（模拟，不产生实际投注）。');
        if (info.tooMany) lines.push('超过单次 ' + info.maxTickets + ' 注上限，请减少号码或改用「预算选号」。');
      }
      return lines;
    }

    function poolOf(zone) { return state.pool[zone]; }
    function dantuoOf(zone) { return state.dantuo[zone]; }

    function gridHtml(zone) {
      var max = maxOf(zone);
      var poolMode = state.mode !== 'dantuo';
      var selected = poolMode ? poolOf(zone) : [];
      var z = dantuoOf(zone);
      var html = '';
      for (var n = 1; n <= max; n++) {
        var cls = 'lab-num';
        var mark = '';
        var title = '点击加入号码池；再次点击移除';
        if (poolMode) {
          if (includes(selected, n)) { cls += ' drag'; title = '号码池：再次点击移除'; }
        } else if (includes(z.lucky, n)) {
          cls += ' lucky'; mark = '🔒'; title = '胆码：再次点击取消';
        } else if (includes(z.drag, n)) {
          cls += ' drag'; title = '拖码：再次点击取消';
        } else {
          title = '点击加入当前点选层';
        }
        html += '<button type="button" class="' + cls + '" data-action="num" data-zone="' + zone + '" data-num="' + n + '" ' +
          'aria-pressed="' + (mark || (poolMode && includes(selected, n)) ? 'true' : 'false') + '" title="' + title + '">' +
          '<span>' + pad2(n) + '</span>' + (mark ? '<i class="lab-lock">' + mark + '</i>' : '') + '</button>';
      }
      return html;
    }

    function chipsHtml(zone) {
      if (state.mode !== 'dantuo') {
        var pool = poolOf(zone);
        if (!pool.length) return '<div class="lab-chips lab-chips-empty">还没有选号；点上面的号码开始。</div>';
        return '<div class="lab-chips"><span class="lab-chip-group"><b>号码池</b>' + pool.map(function (n) {
          return '<button type="button" class="lab-chip drag" data-action="chip" data-zone="' + zone + '" data-kind="pool" data-num="' + n + '" title="移除号码">' + pad2(n) + ' ×</button>';
        }).join('') + '</span></div>';
      }
      var z = dantuoOf(zone);
      var out = '';
      if (z.lucky.length) {
        out += '<span class="lab-chip-group"><b>胆码</b>' + z.lucky.map(function (n) {
          return '<button type="button" class="lab-chip lucky" data-action="chip" data-zone="' + zone + '" data-kind="lucky" data-num="' + n + '" title="移除胆码">' + pad2(n) + ' ×</button>';
        }).join('') + '</span>';
      }
      if (z.drag.length) {
        out += '<span class="lab-chip-group"><b>拖码</b>' + z.drag.map(function (n) {
          return '<button type="button" class="lab-chip drag" data-action="chip" data-zone="' + zone + '" data-kind="drag" data-num="' + n + '" title="移除拖码">' + pad2(n) + ' ×</button>';
        }).join('') + '</span>';
      }
      return out ? '<div class="lab-chips">' + out + '</div>' : '<div class="lab-chips lab-chips-empty">还没有选号；先点选胆码，再补拖码。</div>';
    }

    function zoneHtml(zone) {
      var z = dantuoOf(zone);
      var need = needOf(zone);
      var meta;
      var paint = '';
      if (state.mode === 'dantuo') {
        meta = '需 ' + need + ' 个 · 胆码 ' + z.lucky.length + ' · 拖码 ' + z.drag.length;
        paint = '<div class="lab-paint" role="group" aria-label="' + esc(zoneLabel(zone)) + '点选模式">' +
          '<button type="button" data-action="paint" data-zone="' + zone + '" data-paint="lucky" class="' + (state.paint[zone] === 'lucky' ? 'active' : '') + '">🔒 胆码</button>' +
          '<button type="button" data-action="paint" data-zone="' + zone + '" data-paint="drag" class="' + (state.paint[zone] === 'drag' ? 'active' : '') + '">＋ 拖码</button>' +
          '</div>';
      } else {
        var count = poolOf(zone).length;
        meta = '已选 ' + count + ' 个 · 至少 ' + need + ' 个' + (count < need ? '（还差 ' + (need - count) + ' 个）' : '');
      }
      return '<div class="lab-zone" data-zone="' + zone + '">' +
        '<div class="lab-zone-head">' +
          '<div class="lab-zone-title-wrap"><span class="lab-zone-title">' + esc(zoneLabel(zone)) + '</span>' +
            '<span class="lab-zone-meta">' + meta + '</span></div>' + paint +
        '</div>' +
        '<div class="lab-grid">' + gridHtml(zone) + '</div>' +
        chipsHtml(zone) +
      '</div>';
    }

    function resultHtml() {
      if (!state.last) return '';
      var t = state.last.tickets || [];
      var label = state.last.label || '选号';
      var show = t.slice(0, 60);
      var head = '<div class="lab-result-head"><b>已生成 ' + t.length + ' 注</b>' +
        '<span>' + esc(label) + ' · ' + esc(modeLabel(state.last.mode)) + ' · ' + (t.length * price) + ' 元（模拟）</span></div>';
      var rows = show.map(function (nt, idx) {
        return '<div class="pick-note lab-note"><span class="idx">' + esc(label) + ' ' + (idx + 1) + '</span>' +
          nt.f.map(function (n) { return ball(n, 'f'); }).join('') +
          '<span style="margin:0 3px;color:var(--muted);">|</span>' +
          nt.b.map(function (n) { return ball(n, 'b'); }).join('') +
          '<span class="pred-meta">' + esc(frontMeta(nt.f, zoneCfg('front').bigThreshold)) + '</span></div>';
      }).join('');
      var more = t.length > show.length
        ? '<div class="hint">仅展示前 ' + show.length + ' 注；复制和对照最新一期会使用全部 ' + t.length + ' 注。</div>'
        : '';
      return head + rows + more;
    }

    function controlsHtml(info) {
      var html = '';
      if (state.mode === 'budget') {
        html += '<label class="lab-field">预算（元）' +
          '<input type="number" min="2" max="10000" step="2" value="' + state.budget + '" data-action="budget">' +
          '</label>';
        html += '<label class="lab-field">抽样偏好' +
          '<select data-action="strategy" title="全复式在预算内时不抽样；超预算时才使用">' +
            ['random', 'hot', 'omit', 'balance'].map(function (s) {
              return '<option value="' + s + '"' + (state.strategy === s ? ' selected' : '') + '>' + strategyLabel(s) + '</option>';
            }).join('') +
          '</select></label>';
      } else if (state.mode === 'dantuo') {
        html += '<button type="button" class="btn btn-ghost" data-action="autofill">🎲 自动补足拖码</button>';
      }
      html += '<button type="button" class="btn btn-primary" data-action="generate">' +
        (state.mode === 'compound' ? '生成复式' : state.mode === 'dantuo' ? '生成胆拖' : '按预算生成') + '</button>';
      html += '<button type="button" class="btn btn-ghost" data-action="clear">清空号码</button>';
      html += '<span class="lab-summary ' + (info.valid ? '' : 'invalid') + '">' + esc(headline(info)) + '</span>';
      return html;
    }

    function render() {
      var info = infoForMode();
      var html = '<div class="lab-card">' +
        '<div class="lab-head">' +
          '<div><div class="lab-kicker">选号工作台</div><h3>先选号，再决定怎么买</h3>' +
            '<p>复式看全部组合，胆拖看胆码，预算看金额。三种买法互不混用。</p></div>' +
          '<div class="lab-mode-note">' + esc(hintForMode()) + '</div>' +
        '</div>' +
        '<div class="lab-modes" role="tablist" aria-label="选号买法">' +
          ['compound', 'dantuo', 'budget'].map(function (m) {
            return '<button type="button" data-action="mode" data-mode="' + m + '" class="lab-mode' + (state.mode === m ? ' active' : '') + '">' + modeLabel(m) + '</button>';
          }).join('') +
        '</div>' +
        '<div class="lab-zones">' + zoneHtml('front') + zoneHtml('back') + '</div>' +
        '<div class="lab-controls">' + controlsHtml(info) + '</div>' +
        '<div class="lab-summary-lines">' + summaryText(info).map(function (line) { return '<span>' + esc(line) + '</span>'; }).join('') + '</div>' +
        '<div class="lab-result">' + resultHtml() + '</div>' +
        '<div class="lab-disclaimer">⚠️ 仅用于模拟选号与娱乐；复式、胆拖、预算都只改变组合数量，不改变单注中奖概率，请理性参与。</div>' +
      '</div>';
      rootEl.innerHTML = html;
    }

    function onPoolNumber(zone, n) {
      var pool = poolOf(zone);
      var i = pool.indexOf(n);
      if (i >= 0) pool.splice(i, 1);
      else pool.push(n);
      clearLast();
      render();
    }

    function onDantuoNumber(zone, n) {
      var z = dantuoOf(zone);
      var paint = state.paint[zone];
      if (paint === 'lucky') {
        if (includes(z.lucky, n)) {
          z.lucky.splice(z.lucky.indexOf(n), 1);
        } else if (includes(z.drag, n)) {
          if (z.lucky.length < needOf(zone)) {
            z.drag.splice(z.drag.indexOf(n), 1);
            z.lucky.push(n);
          } else if (opts.toast) {
            opts.toast(zoneLabel(zone) + '胆码最多 ' + needOf(zone) + ' 个', false);
          }
        } else if (z.lucky.length >= needOf(zone)) {
          if (opts.toast) opts.toast(zoneLabel(zone) + '胆码最多 ' + needOf(zone) + ' 个，请切换到拖码', false);
        } else {
          z.lucky.push(n);
          if (z.lucky.length >= needOf(zone)) state.paint[zone] = 'drag';
        }
      } else {
        if (includes(z.drag, n)) {
          z.drag.splice(z.drag.indexOf(n), 1);
        } else if (includes(z.lucky, n)) {
          z.lucky.splice(z.lucky.indexOf(n), 1);
          z.drag.push(n);
        } else {
          z.drag.push(n);
        }
      }
      clearLast();
      render();
    }

    function onChip(zone, kind, n) {
      var arr = kind === 'pool' ? poolOf(zone) : dantuoOf(zone)[kind];
      var i = arr ? arr.indexOf(n) : -1;
      if (i >= 0) arr.splice(i, 1);
      clearLast();
      render();
    }

    function autoFillDantuo() {
      ['front', 'back'].forEach(function (zone) {
        var z = dantuoOf(zone);
        var missing = needOf(zone) - z.lucky.length - z.drag.length;
        if (missing <= 0) return;
        var pool = [];
        for (var n = 1; n <= maxOf(zone); n++) {
          if (!includes(z.lucky, n) && !includes(z.drag, n)) pool.push(n);
        }
        var fill = Core.pickFill(
          { lucky: z.lucky.slice(), drag: pool, fillNeed: missing },
          Object.assign({}, zoneCfg(zone), { key: zone }),
          'random',
          opts.getStats ? opts.getStats() : {},
          Math.random
        );
        z.drag = z.drag.concat(fill).sort(function (a, b) { return a - b; });
        state.paint[zone] = 'drag';
      });
      clearLast();
      render();
      if (opts.toast) opts.toast('已把每个区的拖码补到所需数量，可继续调整', true);
    }

    function generate() {
      var info = infoForMode();
      if (!info.valid) {
        if (opts.toast) opts.toast(info.errors[0] || '请先选号', false);
        return;
      }
      if (state.mode !== 'budget' && info.tooMany) {
        if (opts.toast) opts.toast('共 ' + info.totalCombinations + ' 注，超过 ' + info.maxTickets + ' 注上限，请减少号码或改用预算选号', false);
        return;
      }
      var res;
      if (state.mode === 'compound') {
        res = Core.generate(selectionForMode(), cfg, 'compound');
      } else if (state.mode === 'budget') {
        res = Core.generate(selectionForMode(), cfg, 'budget', {
          budget: state.budget,
          strategy: state.strategy,
          stats: opts.getStats ? opts.getStats() : {}
        });
      } else {
        res = Core.generate(selectionForMode(), cfg, 'full');
      }
      if (!res.ok) {
        if (opts.toast) opts.toast(res.errors[0] || '生成失败', false);
        return;
      }
      var label = state.mode === 'compound' ? '复式' : state.mode === 'dantuo' ? '胆拖' : '预算';
      state.last = {
        mode: state.mode,
        label: label,
        tickets: res.tickets
      };
      render();
      if (opts.onGenerate) {
        opts.onGenerate(res.tickets, {
          label: label,
          mode: state.mode,
          requested: res.requested,
          produced: res.tickets.length,
          totalCombinations: res.totalCombinations
        });
      }
      if (opts.toast) {
        var msg = '已生成 ' + res.tickets.length + ' 注 · ' + (res.tickets.length * price) + ' 元（模拟）';
        if (state.mode === 'budget') {
          msg = '预算 ' + state.budget + ' 元 → 已生成 ' + res.tickets.length + ' 注 · ' + (res.tickets.length * price) + ' 元（模拟）';
          if (!res.withinBudget) msg += '；全复式需 ' + res.fullCost + ' 元';
          else if (res.capLimited) msg += '；单次最多 ' + res.maxTickets + ' 注';
        } else if (res.produced < res.requested) {
          msg += '（候选空间不足，已尽量去重）';
        }
        opts.toast(msg, true);
      }
    }

    function switchMode(next) {
      if (next === state.mode) return;
      var poolHas = state.pool.front.length || state.pool.back.length;
      var dantuoHas = state.dantuo.front.lucky.length || state.dantuo.front.drag.length ||
        state.dantuo.back.lucky.length || state.dantuo.back.drag.length;
      if (next === 'dantuo' && !dantuoHas && poolHas) {
        state.dantuo.front.drag = state.pool.front.slice();
        state.dantuo.back.drag = state.pool.back.slice();
      }
      if ((next === 'compound' || next === 'budget') && !poolHas && dantuoHas) {
        state.pool.front = state.dantuo.front.lucky.concat(state.dantuo.front.drag).sort(function (a, b) { return a - b; });
        state.pool.back = state.dantuo.back.lucky.concat(state.dantuo.back.drag).sort(function (a, b) { return a - b; });
      }
      state.mode = next;
      clearLast();
      render();
    }

    rootEl.addEventListener('click', function (ev) {
      var t = ev.target;
      var numEl = closestAction(t, rootEl, 'num');
      if (numEl) {
        var zone = numEl.getAttribute('data-zone');
        var n = Number(numEl.getAttribute('data-num'));
        if (state.mode === 'dantuo') onDantuoNumber(zone, n);
        else onPoolNumber(zone, n);
        return;
      }
      var chipEl = closestAction(t, rootEl, 'chip');
      if (chipEl) {
        onChip(chipEl.getAttribute('data-zone'), chipEl.getAttribute('data-kind'), Number(chipEl.getAttribute('data-num')));
        return;
      }
      var paintEl = closestAction(t, rootEl, 'paint');
      if (paintEl) {
        state.paint[paintEl.getAttribute('data-zone')] = paintEl.getAttribute('data-paint');
        render();
        return;
      }
      var modeEl = closestAction(t, rootEl, 'mode');
      if (modeEl) {
        switchMode(modeEl.getAttribute('data-mode'));
        return;
      }
      if (closestAction(t, rootEl, 'autofill')) { autoFillDantuo(); return; }
      if (closestAction(t, rootEl, 'generate')) { generate(); return; }
      if (closestAction(t, rootEl, 'clear')) {
        state.pool = { front: [], back: [] };
        state.dantuo = { front: { lucky: [], drag: [] }, back: { lucky: [], drag: [] } };
        state.paint = { front: 'lucky', back: 'lucky' };
        clearLast();
        render();
      }
    });

    rootEl.addEventListener('change', function (ev) {
      var t = ev.target;
      if (t && t.getAttribute('data-action') === 'strategy') {
        state.strategy = t.value;
        clearLast();
        render();
      } else if (t && t.getAttribute('data-action') === 'budget') {
        var v = Number(t.value);
        state.budget = isFinite(v) ? Math.max(2, Math.min(10000, v)) : 2;
        clearLast();
        render();
      }
    });

    render();
    return {
      clear: function () {
        state.pool = { front: [], back: [] };
        state.dantuo = { front: { lucky: [], drag: [] }, back: { lucky: [], drag: [] } };
        state.last = null;
        render();
      },
      getSelection: function () { return selectionForMode(); }
    };
  }

  root.PickLab = { create: create };
})(typeof window !== 'undefined' ? window : this);
