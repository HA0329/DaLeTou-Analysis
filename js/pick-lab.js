/*
 * PickLab — 选号玩法实验室 UI（大乐透 / 双色球共用，零依赖）
 *
 * 交互：
 *   - 每个区先选「幸运号」（胆码，必出），再选「补齐号」（拖码）；
 *   - 三种生成模式：单注补全 / 胆拖全组合 / 抽 N 注；
 *   - 四种补齐策略：随机 / 热号 / 遗漏 / 均衡；
 *   - 生成结果交给页面现有的复制、对照最新一期逻辑复用。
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
    var state = {
      mode: 'single',
      strategy: 'random',
      count: 5,
      paint: { front: 'lucky', back: 'lucky' },
      sel: {
        front: { lucky: [], drag: [] },
        back: { lucky: [], drag: [] }
      },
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

    function zoneState(zone) {
      return state.sel[zone];
    }

    function includes(arr, n) { return arr.indexOf(n) >= 0; }

    function clearLast() {
      state.last = null;
    }

    function summary() {
      return Core.summary(state.sel, cfg, state.mode, state.count);
    }

    function modeLabel(mode) {
      return mode === 'full' ? '胆拖全组合' : mode === 'sample' ? '抽 N 注' : '单注补全';
    }

    function strategyLabel(strategy) {
      return { random: '随机补齐', hot: '热号补齐', omit: '遗漏补齐', balance: '均衡补齐' }[strategy] || strategy;
    }

    function summaryText() {
      var s = summary();
      var f = s.front, b = s.back;
      var lines = [];
      lines.push(zoneLabel('front') + '：' + (f.lucky.length ? '锁 ' + f.lucky.length + ' 个幸运号' : '未锁幸运号') +
        '，补齐池 ' + f.drag.length + ' 个；' + (f.ok ? '可组成 ' + f.combinations + ' 种' : '选择不完整'));
      lines.push(zoneLabel('back') + '：' + (b.lucky.length ? '锁 ' + b.lucky.length + ' 个幸运号' : '未锁幸运号') +
        '，补齐池 ' + b.drag.length + ' 个；' + (b.ok ? '可组成 ' + b.combinations + ' 种' : '选择不完整'));
      if (s.valid) {
        lines.push('预计 ' + s.estimated + ' 注 · ' + s.cost + ' 元（仅模拟，不产生实际投注）');
      } else {
        lines.push(s.errors.length ? s.errors[0] : '请先补足号码');
      }
      return lines;
    }

    function gridHtml(zone) {
      var z = zoneState(zone);
      var max = maxOf(zone);
      var html = '';
      for (var n = 1; n <= max; n++) {
        var cls = 'lab-num';
        var mark = '';
        if (includes(z.lucky, n)) { cls += ' lucky'; mark = '🔒'; }
        else if (includes(z.drag, n)) cls += ' drag';
        html += '<button type="button" class="' + cls + '" data-action="num" data-zone="' + zone + '" data-num="' + n + '" ' +
          'aria-pressed="' + (mark ? 'true' : 'false') + '" title="' +
          (mark ? '幸运号：再次点击取消' : (includes(z.drag, n) ? '补齐号：再次点击取消' : '点击加入当前点选层')) + '">' +
          '<span>' + pad2(n) + '</span>' + (mark ? '<i class="lab-lock">' + mark + '</i>' : '') + '</button>';
      }
      return html;
    }

    function chipsHtml(zone) {
      var z = zoneState(zone);
      var out = '';
      if (z.lucky.length) {
        out += '<span class="lab-chip-group"><b>🔒 幸运</b>' + z.lucky.map(function (n) {
          return '<button type="button" class="lab-chip lucky" data-action="chip" data-zone="' + zone + '" data-kind="lucky" data-num="' + n + '" title="移除幸运号">' + pad2(n) + ' ×</button>';
        }).join('') + '</span>';
      }
      if (z.drag.length) {
        out += '<span class="lab-chip-group"><b>＋ 补齐</b>' + z.drag.map(function (n) {
          return '<button type="button" class="lab-chip drag" data-action="chip" data-zone="' + zone + '" data-kind="drag" data-num="' + n + '" title="移除补齐号">' + pad2(n) + ' ×</button>';
        }).join('') + '</span>';
      }
      return out ? '<div class="lab-chips">' + out + '</div>' : '<div class="lab-chips lab-chips-empty">还没有选号；点上面的号码开始。</div>';
    }

    function zoneHtml(zone) {
      var z = zoneState(zone);
      var need = needOf(zone);
      var paint = state.paint[zone];
      return '<div class="lab-zone" data-zone="' + zone + '">' +
        '<div class="lab-zone-head">' +
          '<div class="lab-zone-title-wrap"><span class="lab-zone-title">' + esc(zoneLabel(zone)) + '</span>' +
            '<span class="lab-zone-meta">需 ' + need + ' 个 · 已锁 ' + z.lucky.length + ' · 补齐 ' + z.drag.length + '</span></div>' +
          '<div class="lab-paint" role="group" aria-label="' + esc(zoneLabel(zone)) + '点选模式">' +
            '<button type="button" data-action="paint" data-zone="' + zone + '" data-paint="lucky" class="' + (paint === 'lucky' ? 'active' : '') + '">🔒 幸运号</button>' +
            '<button type="button" data-action="paint" data-zone="' + zone + '" data-paint="drag" class="' + (paint === 'drag' ? 'active' : '') + '">＋ 补齐号</button>' +
          '</div>' +
        '</div>' +
        '<div class="lab-grid">' + gridHtml(zone) + '</div>' +
        chipsHtml(zone) +
      '</div>';
    }

    function resultHtml() {
      if (!state.last) return '';
      var t = state.last.tickets || [];
      var label = state.last.label || '幸运选号';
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

    function render() {
      var s = summary();
      var hint = state.mode === 'full'
        ? '展开全部胆拖组合；组合超过 ' + s.maxTickets + ' 注会提示改用抽样。'
        : state.mode === 'sample'
          ? '每注都含幸运号，从候选空间抽 N 注；默认 5 注，成本更可控。'
          : '从补齐池随机补足，只生成 1 注；点“生成”可换一批补齐结果。';
      var html = '<div class="lab-card">' +
        '<div class="lab-head">' +
          '<div><div class="lab-kicker">NEW · 幸运锁号</div><h3>把幸运号锁住，其余交给策略</h3>' +
            '<p>先在每个区点选「幸运号」，再切到「补齐号」补足剩余位置。幸运号每注必出。</p></div>' +
          '<div class="lab-mode-note">' + esc(hint) + '</div>' +
        '</div>' +
        '<div class="lab-modes" role="tablist" aria-label="生成模式">' +
          ['single', 'full', 'sample'].map(function (m) {
            return '<button type="button" data-action="mode" data-mode="' + m + '" class="lab-mode' + (state.mode === m ? ' active' : '') + '">' + modeLabel(m) + '</button>';
          }).join('') +
        '</div>' +
        '<div class="lab-zones">' + zoneHtml('front') + zoneHtml('back') + '</div>' +
        '<div class="lab-controls">' +
          '<label class="lab-field">补齐策略' +
            '<select data-action="strategy"' + (state.mode === 'full' ? ' disabled' : '') + ' title="全组合模式下不参与补齐策略">' +
              ['random', 'hot', 'omit', 'balance'].map(function (s) {
                return '<option value="' + s + '"' + (state.strategy === s ? ' selected' : '') + '>' + strategyLabel(s) + '</option>';
              }).join('') +
            '</select>' +
          '</label>' +
          '<label class="lab-field lab-count"' + (state.mode === 'sample' ? '' : ' hidden') + '>抽取注数' +
            '<input type="number" min="1" max="' + s.maxTickets + '" step="1" value="' + state.count + '" data-action="count">' +
          '</label>' +
          '<button type="button" class="btn btn-ghost" data-action="autofill">🎲 自动补足</button>' +
          '<button type="button" class="btn btn-primary" data-action="generate">生成玩法</button>' +
          '<button type="button" class="btn btn-ghost" data-action="clear">清空选号</button>' +
          '<span class="lab-summary ' + (s.valid ? '' : 'invalid') + '">' +
            (s.valid ? ('预计 ' + s.estimated + ' 注 · ' + s.cost + ' 元') : esc(s.errors[0] || '请补足号码')) +
          '</span>' +
        '</div>' +
        '<div class="lab-summary-lines">' + summaryText().map(function (line) { return '<span>' + esc(line) + '</span>'; }).join('') + '</div>' +
        '<div class="lab-result">' + resultHtml() + '</div>' +
        '<div class="lab-disclaimer">⚠️ 仅用于模拟选号与娱乐；幸运号、热号、遗漏都不改变单注中奖概率，请理性参与。</div>' +
      '</div>';
      rootEl.innerHTML = html;
    }

    function removeFrom(zone, kind, n) {
      var z = zoneState(zone);
      var arr = kind === 'lucky' ? z.lucky : z.drag;
      var i = arr.indexOf(n);
      if (i >= 0) arr.splice(i, 1);
    }

    function onNumber(zone, n) {
      var z = zoneState(zone);
      var paint = state.paint[zone];
      if (paint === 'lucky') {
        if (includes(z.lucky, n)) removeFrom(zone, 'lucky', n);
        else if (includes(z.drag, n)) {
          if (opts.toast) opts.toast('这个号已在补齐池，先取消补齐号再锁为幸运号', false);
          return;
        } else if (z.lucky.length >= needOf(zone)) {
          if (opts.toast) opts.toast(zoneLabel(zone) + '幸运号最多 ' + needOf(zone) + ' 个，请切换到补齐号', false);
          return;
        } else {
          z.lucky.push(n);
          if (z.lucky.length >= needOf(zone)) state.paint[zone] = 'drag';
        }
      } else {
        if (includes(z.drag, n)) removeFrom(zone, 'drag', n);
        else if (includes(z.lucky, n)) {
          if (opts.toast) opts.toast('这个号已经是幸运号，不需要再放进补齐池', false);
          return;
        } else {
          z.drag.push(n);
        }
      }
      clearLast();
      render();
    }

    function onChip(zone, kind, n) {
      removeFrom(zone, kind, n);
      clearLast();
      render();
    }

    function autoFill() {
      ['front', 'back'].forEach(function (zone) {
        var z = zoneState(zone);
        var missing = needOf(zone) - z.lucky.length - z.drag.length;
        if (missing <= 0) return;
        var pool = [];
        for (var n = 1; n <= maxOf(zone); n++) {
          if (!includes(z.lucky, n) && !includes(z.drag, n)) pool.push(n);
        }
        var stats = opts.getStats ? opts.getStats() : {};
        var fill = Core.pickFill({ lucky: z.lucky.slice(), drag: pool, fillNeed: missing }, zoneCfg(zone), state.strategy, stats, Math.random);
        z.drag = z.drag.concat(fill).sort(function (a, b) { return a - b; });
        state.paint[zone] = 'drag';
      });
      clearLast();
      render();
      if (opts.toast) opts.toast('已随机补足到每个区所需号码数，可继续调整', true);
    }

    function generate() {
      var s = summary();
      if (!s.valid) {
        if (opts.toast) opts.toast(s.errors[0] || '请先补足号码', false);
        return;
      }
      if (s.tooMany) {
        if (opts.toast) opts.toast('全组合共 ' + s.totalCombinations + ' 注，超过上限，请减少补齐号或改用抽 N 注', false);
        return;
      }
      var res = Core.generate(state.sel, cfg, state.mode, {
        count: state.count,
        strategy: state.strategy,
        stats: opts.getStats ? opts.getStats() : {}
      });
      if (!res.ok) {
        if (opts.toast) opts.toast(res.errors[0] || '生成失败', false);
        return;
      }
      var label = state.mode === 'full' ? '幸运胆拖' : state.mode === 'sample' ? '幸运采样' : '幸运单注';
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
        var msg = '已生成 ' + res.tickets.length + ' 注' +
          (res.produced < res.requested ? '（候选空间不足，已尽量去重）' : '') +
          ' · ' + (res.tickets.length * price) + ' 元（模拟）';
        opts.toast(msg, true);
      }
    }

    rootEl.addEventListener('click', function (ev) {
      var t = ev.target;
      var numEl = closestAction(t, rootEl, 'num');
      if (numEl) {
        onNumber(numEl.getAttribute('data-zone'), Number(numEl.getAttribute('data-num')));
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
        state.mode = modeEl.getAttribute('data-mode');
        clearLast();
        render();
        return;
      }
      if (closestAction(t, rootEl, 'autofill')) { autoFill(); return; }
      if (closestAction(t, rootEl, 'generate')) { generate(); return; }
      if (closestAction(t, rootEl, 'clear')) {
        state.sel = { front: { lucky: [], drag: [] }, back: { lucky: [], drag: [] } };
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
      } else if (t && t.getAttribute('data-action') === 'count') {
        state.count = Math.max(1, Math.min(Number(t.value) || 1, Number(cfg.maxTickets) || 500));
        clearLast();
        render();
      }
    });

    render();
    return {
      clear: function () {
        state.sel = { front: { lucky: [], drag: [] }, back: { lucky: [], drag: [] } };
        state.last = null;
        render();
      },
      getSelection: function () { return state.sel; }
    };
  }

  root.PickLab = { create: create };
})(typeof window !== 'undefined' ? window : this);
