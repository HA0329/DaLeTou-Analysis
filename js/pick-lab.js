/*
 * PickLab — 选号玩法实验室 UI（大乐透 / 双色球共用，零依赖）
 *
 * 统一模型：先选「固定号」，再填每个区「随机补几个」，生成一张复式/胆拖号码。
 *   - 复式：固定号 + 随机补号组成号码池；金额 = C(前区总数,5) × C(后区总数,2) × 2。
 *   - 胆拖：固定号是胆码，随机补号是拖码；金额 = C(拖码数,需补数) × ... × 2。
 *   - 预算：给固定号和“最多想补几个”，自动缩减随机补号，使金额不超过预算。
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

    (function syncPageHint() {
      if (typeof document === 'undefined') return;
      var hint = document.querySelector('#pick .hint');
      if (hint) {
        hint.textContent = '先选固定号，再填随机补几个；生成一张复式号码，直接显示注数和金额。例：' + fLabel + '固定 01 02 + 随机补 4 个，' + bLabel + '固定 01 02 + 随机补 2 个，得到 6+4 的复式号码。所有玩法仅为模拟娱乐，不提高单注中奖概率。';
      }
    })();

    var state = {
      mode: 'compound',
      fixed: { front: [], back: [] },
      fill: { front: 0, back: 0 },
      budget: 20,
      strategy: 'random',
      last: null
    };

    function zoneCfg(zone) { return zone === 'front' ? frontCfg : backCfg; }
    function zoneLabel(zone) { return zoneCfg(zone).label || (zone === 'front' ? '前区' : '后区'); }
    function needOf(zone) { return Number(zoneCfg(zone).need) || 0; }
    function maxOf(zone) { return Number(zoneCfg(zone).max) || 0; }
    function includes(arr, n) { return arr.indexOf(n) >= 0; }
    function fixedOf(zone) { return state.fixed[zone]; }
    function maxFillOf(zone) {
      var fixed = fixedOf(zone);
      if (state.mode === 'dantuo' && fixed.length >= needOf(zone)) return 0;
      return Math.max(0, maxOf(zone) - fixed.length);
    }
    function minFillOf(zone) { return Math.max(0, needOf(zone) - fixedOf(zone).length); }

    function selection() {
      return {
        front: { fixed: fixedOf('front').slice(), fill: state.fill.front },
        back: { fixed: fixedOf('back').slice(), fill: state.fill.back }
      };
    }

    function kind() {
      return state.mode === 'dantuo' ? 'dantuo' : state.mode === 'budget' ? 'budget' : 'compound';
    }

    function plan() {
      return Core.planChoice(kind(), selection(), cfg, { budget: state.budget });
    }

    function clearLast() { state.last = null; }

    function clampFill(zone) {
      var max = maxFillOf(zone);
      var v = Number(state.fill[zone]);
      if (!isFinite(v)) v = 0;
      state.fill[zone] = Math.max(0, Math.min(max, Math.floor(v)));
    }

    function modeLabel(mode) {
      return { compound: '复式', dantuo: '胆拖', budget: '预算' }[mode] || mode;
    }

    function fullModeLabel(mode) {
      return { compound: '复式', dantuo: '胆拖', budget: '预算' }[mode] || mode;
    }

    function strategyLabel(strategy) {
      return { random: '随机', hot: '热号', omit: '遗漏', balance: '均衡' }[strategy] || strategy;
    }

    function hintForMode() {
      if (state.mode === 'compound') return '固定号 + 随机补号，组成一张复式号码；固定号一定在这张复式里，补号从不重复的剩余号码里随机抽取。';
      if (state.mode === 'dantuo') return '固定号当胆码，随机补号当拖码；胆码每注必出，拖码只补剩余位置。';
      return '先填固定号和最多想补几个，系统在预算内自动缩减随机补号，保持至少 ' + fNeed + '+' + bNeed + '。';
    }

    function headingText() {
      if (state.mode === 'dantuo') return '固定号当胆码，随机补号当拖码，生成一张胆拖号码';
      if (state.mode === 'budget') return '固定号 + 补号上限，按预算生成一张复式号码';
      return '固定号 + 随机补号，生成一张复式号码';
    }

    function introText() {
      if (state.mode === 'dantuo') return '先选胆码，再填想随机补几个拖码。结果只显示一张胆拖号码，并直接给出注数和金额。';
      if (state.mode === 'budget') return '先选固定号、填最多想补几个，再设预算；系统会在预算内自动缩减补号。';
      return '先选固定号，再填每个区想随机补几个。生成结果只显示一张复式号码，并直接给出注数和金额。';
    }

    function headline(p) {
      if (!p.valid) return '未完成';
      return (state.mode === 'budget' ? '预算内 ' : '') + p.notes + ' 注 · ' + p.cost + ' 元';
    }

    function summaryText(p) {
      if (!p.valid) return (p.errors && p.errors.length ? p.errors : ['请先选固定号并填写补号数量']);
      var lines = [];
      var f = p.front;
      var b = p.back;
      if (state.mode === 'budget') {
        lines.push('预算 ' + p.budget + ' 元；实际随机补 ' + p.fill.front + '+' + p.fill.back + ' → ' + p.totalFront + '+' + p.totalBack + '。');
        if (p.desired) lines.push('想补 ' + p.desired.front + '+' + p.desired.back + ' 个：' + p.desired.notes + ' 注 · ' + p.desired.cost + ' 元。');
        lines.push('预算内：' + p.notes + ' 注 · ' + p.cost + ' 元（' + price + ' 元/注）。');
        if (p.capped) lines.push('预算或单次上限限制，已自动减少补号；最少保持 ' + fNeed + '+' + bNeed + '。');
      } else if (state.mode === 'dantuo') {
        lines.push('胆码 ' + f.fixed.length + '+' + b.fixed.length + ' 个，随机拖码 ' + f.fill + '+' + b.fill + ' 个 → 共 ' + p.totalFront + '+' + p.totalBack + ' 个。');
        lines.push('C(' + f.fill + ',' + (f.need - f.fixed.length) + ') × C(' + b.fill + ',' + (b.need - b.fixed.length) + ') = ' + p.notes + ' 注 · ' + p.cost + ' 元（' + price + ' 元/注）。');
      } else {
        lines.push('固定 ' + f.fixed.length + '+' + b.fixed.length + ' 个，随机补 ' + f.fill + '+' + b.fill + ' 个 → 共 ' + p.totalFront + '+' + p.totalBack + ' 个。');
        lines.push('C(' + p.totalFront + ',' + f.need + ') × C(' + p.totalBack + ',' + b.need + ') = ' + p.notes + ' 注 · ' + p.cost + ' 元（' + price + ' 元/注）。');
      }
      return lines;
    }

    function gridHtml(zone) {
      var fixed = fixedOf(zone);
      var max = maxOf(zone);
      var html = '';
      var isDantuo = state.mode === 'dantuo';
      for (var n = 1; n <= max; n++) {
        var on = includes(fixed, n);
        html += '<button type="button" class="lab-num' + (on ? ' lucky' : '') + '" data-action="num" data-zone="' + zone + '" data-num="' + n + '" ' +
          'aria-pressed="' + (on ? 'true' : 'false') + '" title="' + (on ? (isDantuo ? '胆码：再次点击取消' : '固定号：再次点击取消') : (isDantuo ? '点击加入胆码' : '点击加入固定号')) + '">' +
          '<span>' + pad2(n) + '</span>' + (on ? '<i class="lab-lock">🔒</i>' : '') + '</button>';
      }
      return html;
    }

    function chipsHtml(zone) {
      var fixed = fixedOf(zone);
      if (!fixed.length) {
        return '<div class="lab-chips lab-chips-empty">' + (state.mode === 'dantuo' ? '还没有胆码；点上面的号码开始。' : '还没有固定号；点上面的号码开始。') + '</div>';
      }
      return '<div class="lab-chips"><span class="lab-chip-group"><b>' + (state.mode === 'dantuo' ? '胆码' : '固定号') + '</b>' +
        fixed.map(function (n) {
          return '<button type="button" class="lab-chip lucky" data-action="chip" data-zone="' + zone + '" data-num="' + n + '" title="移除">' + pad2(n) + ' ×</button>';
        }).join('') + '</span></div>';
    }

    function zoneHtml(zone) {
      var fixed = fixedOf(zone);
      var need = needOf(zone);
      var total = fixed.length + state.fill[zone];
      var meta = (state.mode === 'dantuo' ? '胆码 ' : '固定 ') + fixed.length + ' 个 · 随机补 ' + state.fill[zone] + ' 个 · 共 ' + total + ' 个';
      meta += total < need ? '（还差 ' + (need - total) + ' 个）' : '（已满足至少 ' + need + ' 个）';
      return '<div class="lab-zone" data-zone="' + zone + '">' +
        '<div class="lab-zone-head"><div class="lab-zone-title-wrap"><span class="lab-zone-title">' + esc(zoneLabel(zone)) + '</span>' +
          '<span class="lab-zone-meta">' + meta + '</span></div></div>' +
        '<div class="lab-grid">' + gridHtml(zone) + '</div>' +
        chipsHtml(zone) +
      '</div>';
    }

    function fillField(zone) {
      return '<label class="lab-field">' + esc(zoneLabel(zone)) + '随机补' +
        '<input type="number" min="0" max="' + maxFillOf(zone) + '" step="1" value="' + state.fill[zone] + '" data-action="fill" data-zone="' + zone + '" title="从剩余号码中随机补几个">' +
        '</label>';
    }

    function controlsHtml(p) {
      var html = '';
      if (state.mode === 'budget') {
        html += '<label class="lab-field">预算（元）' +
          '<input type="number" min="2" max="10000" step="2" value="' + state.budget + '" data-action="budget">' +
          '</label>';
      }
      html += fillField('front') + fillField('back');
      html += '<label class="lab-field">补号偏好' +
        '<select data-action="strategy" title="随机补号时使用的偏好">' +
          ['random', 'hot', 'omit', 'balance'].map(function (s) {
            return '<option value="' + s + '"' + (state.strategy === s ? ' selected' : '') + '>' + strategyLabel(s) + '</option>';
          }).join('') +
        '</select></label>';
      html += '<button type="button" class="btn btn-ghost" data-action="autofill">补到最少 ' + fNeed + '+' + bNeed + '</button>';
      html += '<button type="button" class="btn btn-primary" data-action="generate">' +
        (state.mode === 'compound' ? '生成复式号码' : state.mode === 'dantuo' ? '生成胆拖号码' : '按预算生成') + '</button>';
      html += '<button type="button" class="btn btn-ghost" data-action="clear">清空号码</button>';
      html += '<span class="lab-summary ' + (p.valid ? '' : 'invalid') + '">' + esc(headline(p)) + '</span>';
      return html;
    }

    function specHtml() {
      var fTotal = fixedOf('front').length + state.fill.front;
      var bTotal = fixedOf('back').length + state.fill.back;
      var fMin = Math.max(needOf('front'), fixedOf('front').length);
      var bMin = Math.max(needOf('back'), fixedOf('back').length);
      var fMax = fixedOf('front').length + maxFillOf('front');
      var bMax = fixedOf('back').length + maxFillOf('back');
      return '<div class="lab-spec">' +
        '<span class="lab-spec-title">生成规格</span>' +
        '<label>' + esc(zoneLabel('front')) + ' <input type="number" min="' + fMin + '" max="' + fMax + '" step="1" value="' + fTotal + '" data-action="total" data-zone="front" title="' + esc(zoneLabel('front')) + '固定号 + 随机补号的总个数"> 个</label>' +
        '<span class="lab-spec-plus">+</span>' +
        '<label>' + esc(zoneLabel('back')) + ' <input type="number" min="' + bMin + '" max="' + bMax + '" step="1" value="' + bTotal + '" data-action="total" data-zone="back" title="' + esc(zoneLabel('back')) + '固定号 + 随机补号的总个数"> 个</label>' +
        '<span class="lab-spec-note">几加几都能直接改；' + esc(zoneLabel('front')) + '至少 ' + needOf('front') + '、' + esc(zoneLabel('back')) + '至少 ' + needOf('back') + '，补号会自动换算。</span>' +
      '</div>';
    }

    function resultHtml() {
      if (!state.last) return '';
      var p = state.last.plan;
      var s = state.last.set;
      var head = '<div class="lab-result-head"><b>' + esc(modeLabel(state.last.mode)) + '号码</b>' +
        '<span style="font-size:14px;color:var(--ink);font-weight:700;">' + p.totalFront + '+' + p.totalBack + ' · ' + p.notes + ' 注 · ' + p.cost + ' 元</span></div>';
      var body;
      if (state.last.mode === 'dantuo') {
        body = '<div class="pick-note lab-note"><span class="idx">胆码</span>' +
          s.fixed.front.map(function (n) { return ball(n, 'f'); }).join('') +
          '<span style="margin:0 3px;color:var(--muted);">|</span>' +
          s.fixed.back.map(function (n) { return ball(n, 'b'); }).join('') + '</div>' +
          '<div class="pick-note lab-note"><span class="idx">拖码</span>' +
          (s.fill.front.length ? s.fill.front.map(function (n) { return ball(n, 'f'); }).join('') : '<span class="hint">—</span>') +
          '<span style="margin:0 3px;color:var(--muted);">|</span>' +
          (s.fill.back.length ? s.fill.back.map(function (n) { return ball(n, 'b'); }).join('') : '<span class="hint">—</span>') + '</div>';
      } else {
        body = '<div class="pick-note lab-note"><span class="idx">号码</span>' +
          s.front.map(function (n) { return ball(n, 'f'); }).join('') +
          '<span style="margin:0 3px;color:var(--muted);">|</span>' +
          s.back.map(function (n) { return ball(n, 'b'); }).join('') + '</div>';
      }
      var detail = '<div class="hint">' +
        (state.last.mode === 'dantuo'
          ? '胆码每注必出；'
          : '固定号始终在这张复式号码中；') +
        '固定 ' + p.fixed.front.length + '+' + p.fixed.back.length +
        ' 个；随机补 ' + p.fill.front + '+' + p.fill.back + ' 个。点击上方「复制结果」会复制展开后的 ' + p.notes + ' 注。</div>';
      return head + body + detail;
    }

    function render() {
      var p = plan();
      var html = '<div class="lab-card">' +
        '<div class="lab-head"><div><div class="lab-kicker">选号工作台</div><h3>' + esc(headingText()) + '</h3>' +
          '<p>' + esc(introText()) + '</p></div>' +
          '<div class="lab-mode-note">' + esc(hintForMode()) + '</div></div>' +
        '<div class="lab-modes" role="tablist" aria-label="选号买法">' +
          ['compound', 'dantuo', 'budget'].map(function (m) {
            return '<button type="button" data-action="mode" data-mode="' + m + '" class="lab-mode' + (state.mode === m ? ' active' : '') + '">' + fullModeLabel(m) + '</button>';
          }).join('') + '</div>' +
        '<div class="lab-zones">' + zoneHtml('front') + zoneHtml('back') + '</div>' +
        specHtml() +
        '<div class="lab-controls">' + controlsHtml(p) + '</div>' +
        '<div class="lab-summary-lines">' + summaryText(p).map(function (line) { return '<span>' + esc(line) + '</span>'; }).join('') + '</div>' +
        '<div class="lab-result">' + resultHtml() + '</div>' +
        '<div class="lab-disclaimer">⚠️ 仅用于模拟选号与娱乐；固定号、随机补号、复式、胆拖、预算都只改变组合数量，不改变单注中奖概率，请理性参与。单次最多生成 500 注；超过时会提示减少补号或改用预算。</div>' +
      '</div>';
      rootEl.innerHTML = html;
    }

    function onFixed(zone, n) {
      var fixed = fixedOf(zone);
      var i = fixed.indexOf(n);
      if (i >= 0) {
        fixed.splice(i, 1);
      } else {
        if (state.mode === 'dantuo' && fixed.length >= needOf(zone)) {
          if (opts.toast) opts.toast(zoneLabel(zone) + '胆码最多 ' + needOf(zone) + ' 个；更多号码请用随机补号', false);
          return;
        }
        if (fixed.length >= maxOf(zone)) {
          if (opts.toast) opts.toast(zoneLabel(zone) + '固定号已达上限', false);
          return;
        }
        fixed.push(n);
      }
      clampFill(zone);
      clearLast();
      render();
    }

    function onFill(zone, value) {
      var v = Number(value);
      if (!isFinite(v)) v = 0;
      state.fill[zone] = Math.max(0, Math.min(maxFillOf(zone), Math.floor(v)));
      clearLast();
      render();
    }

    function onTotal(zone, value) {
      var v = Number(value);
      if (!isFinite(v)) v = needOf(zone);
      v = Math.floor(v);
      var fixedCount = fixedOf(zone).length;
      var minTotal = Math.max(needOf(zone), fixedCount);
      var maxTotal = fixedCount + maxFillOf(zone);
      if (v < minTotal) v = minTotal;
      if (v > maxTotal) v = maxTotal;
      state.fill[zone] = Math.max(0, v - fixedCount);
      clampFill(zone);
      clearLast();
      render();
    }

    function autoMinFill() {
      ['front', 'back'].forEach(function (zone) {
        state.fill[zone] = minFillOf(zone);
        clampFill(zone);
      });
      clearLast();
      render();
      if (opts.toast) opts.toast('已补到最少 ' + fNeed + '+' + bNeed + '，可继续增加补号', true);
    }

    function switchMode(next) {
      if (next === state.mode) return;
      if (next === 'dantuo') {
        var trimmed = false;
        ['front', 'back'].forEach(function (zone) {
          if (state.fixed[zone].length > needOf(zone)) {
            state.fixed[zone] = state.fixed[zone].slice(0, needOf(zone));
            trimmed = true;
          }
        });
        if (trimmed && opts.toast) opts.toast('胆拖模式的胆码每个区最多 ' + fNeed + '+' + bNeed + ' 个，已保留前面的号码', false);
      }
      state.mode = next;
      ['front', 'back'].forEach(function (zone) {
        clampFill(zone);
      });
      clearLast();
      render();
    }

    function generate() {
      var p = plan();
      if (!p.valid) {
        if (opts.toast) opts.toast(p.errors[0] || '请先选固定号并填写补号数量', false);
        return;
      }
      var res = Core.generateChoice(kind(), selection(), cfg, {
        budget: state.budget,
        strategy: state.strategy,
        stats: opts.getStats ? opts.getStats() : {}
      });
      if (!res.ok) {
        if (opts.toast) opts.toast(res.errors[0] || '生成失败', false);
        return;
      }
      var label = modeLabel(state.mode);
      state.last = {
        mode: state.mode,
        label: label,
        tickets: res.tickets,
        set: res.set,
        plan: res.plan
      };
      render();
      if (opts.onGenerate) {
        opts.onGenerate(res.tickets, {
          label: label,
          mode: state.mode,
          requested: res.requested,
          produced: res.tickets.length,
          totalCombinations: res.totalCombinations,
          notes: res.plan.notes,
          cost: res.plan.cost
        });
      }
      if (opts.toast) {
        var msg = label + '号码：' + res.plan.totalFront + '+' + res.plan.totalBack + ' · ' + res.plan.notes + ' 注 · ' + res.plan.cost + ' 元（模拟）';
        if (state.mode === 'budget' && res.plan.capped) msg += '；已按预算减少补号';
        opts.toast(msg, true);
      }
    }

    rootEl.addEventListener('click', function (ev) {
      var t = ev.target;
      var numEl = closestAction(t, rootEl, 'num');
      if (numEl) {
        onFixed(numEl.getAttribute('data-zone'), Number(numEl.getAttribute('data-num')));
        return;
      }
      var chipEl = closestAction(t, rootEl, 'chip');
      if (chipEl) {
        onFixed(chipEl.getAttribute('data-zone'), Number(chipEl.getAttribute('data-num')));
        return;
      }
      var modeEl = closestAction(t, rootEl, 'mode');
      if (modeEl) { switchMode(modeEl.getAttribute('data-mode')); return; }
      if (closestAction(t, rootEl, 'autofill')) { autoMinFill(); return; }
      if (closestAction(t, rootEl, 'generate')) { generate(); return; }
      if (closestAction(t, rootEl, 'clear')) {
        state.fixed = { front: [], back: [] };
        state.fill = { front: 0, back: 0 };
        clearLast();
        render();
      }
    });

    rootEl.addEventListener('change', function (ev) {
      var t = ev.target;
      if (!t) return;
      if (t.getAttribute('data-action') === 'total') {
        onTotal(t.getAttribute('data-zone'), t.value);
      } else if (t.getAttribute('data-action') === 'fill') {
        onFill(t.getAttribute('data-zone'), t.value);
      } else if (t.getAttribute('data-action') === 'budget') {
        var v = Number(t.value);
        state.budget = isFinite(v) ? Math.max(2, Math.min(10000, v)) : 2;
        clearLast();
        render();
      } else if (t.getAttribute('data-action') === 'strategy') {
        state.strategy = t.value;
        clearLast();
        render();
      }
    });

    render();
    return {
      clear: function () {
        state.fixed = { front: [], back: [] };
        state.fill = { front: 0, back: 0 };
        state.last = null;
        render();
      },
      getSelection: function () { return selection(); }
    };
  }

  root.PickLab = { create: create };
})(typeof window !== 'undefined' ? window : this);
