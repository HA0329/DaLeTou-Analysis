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
    var maxTickets = Number(cfg.maxTickets) || 500;

    var state = {
      mode: 'compound',
      fixed: { front: [], back: [] },
      fill: { front: 0, back: 0 },
      autoFill: { front: true, back: true },
      budget: 20,
      strategy: 'random',
      last: null,
      lastSignature: null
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

    function applyAutoFill(zone) {
      if (state.autoFill[zone]) {
        state.fill[zone] = fixedOf(zone).length ? minFillOf(zone) : 0;
      }
      clampFill(zone);
    }

    function selection() {
      return {
        front: { fixed: fixedOf('front').slice(), fill: state.fill.front },
        back: { fixed: fixedOf('back').slice(), fill: state.fill.back }
      };
    }

    function signature() {
      return JSON.stringify({
        mode: state.mode,
        budget: state.budget,
        strategy: state.strategy,
        front: { fixed: fixedOf('front').slice(), fill: state.fill.front },
        back: { fixed: fixedOf('back').slice(), fill: state.fill.back }
      });
    }

    function kind() {
      return state.mode === 'dantuo' ? 'dantuo' : state.mode === 'budget' ? 'budget' : 'compound';
    }

    function plan() {
      return Core.planChoice(kind(), selection(), cfg, { budget: state.budget });
    }

    function clearLast() {
      var had = !!state.last;
      state.last = null;
      state.lastSignature = null;
      if (had && opts.onInvalidate) opts.onInvalidate();
    }

    function clampFill(zone) {
      var max = maxFillOf(zone);
      var v = Number(state.fill[zone]);
      if (!isFinite(v)) v = 0;
      state.fill[zone] = Math.max(0, Math.min(max, Math.floor(v)));
    }

    function modeLabel(mode) {
      return { compound: '复式', dantuo: '胆拖', budget: '预算' }[mode] || mode;
    }

    function strategyLabel(strategy) {
      return { random: '随机', hot: '热号', omit: '遗漏', balance: '均衡' }[strategy] || strategy;
    }

    function hintForMode() {
      if (state.mode === 'compound') return '固定号 + 随机补号，组成一张复式号码；固定号一定在这张复式里，补号从不重复的剩余号码里随机抽取。展开成单注时按普通复式组合；要每注都含固定号请切换到胆拖。';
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
        var reduced = p.desired && (p.desired.front !== p.fill.front || p.desired.back !== p.fill.back);
        if (reduced) {
          lines.push('预算 ' + p.budget + ' 元；想补 ' + p.desired.front + '+' + p.desired.back + ' 个，预算内实际补 ' + p.fill.front + '+' + p.fill.back + ' → ' + p.totalFront + '+' + p.totalBack + '。');
          lines.push('目标规格：' + p.desired.notes + ' 注 · ' + p.desired.cost + ' 元；预算内：' + p.notes + ' 注 · ' + p.cost + ' 元（' + price + ' 元/注）。');
        } else {
          lines.push('预算 ' + p.budget + ' 元；随机补 ' + p.fill.front + '+' + p.fill.back + ' 个 → ' + p.totalFront + '+' + p.totalBack + '。');
          lines.push('预算内：' + p.notes + ' 注 · ' + p.cost + ' 元（' + price + ' 元/注）。');
        }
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
      var dantuoFull = isDantuo && fixed.length >= needOf(zone);
      for (var n = 1; n <= max; n++) {
        var on = includes(fixed, n);
        var title = on
          ? (isDantuo ? '胆码：再次点击取消' : '固定号：再次点击取消')
          : (dantuoFull ? '胆码已满；请在「补拖码」里增加拖码' : (isDantuo ? '点击加入胆码' : '点击加入固定号'));
        html += '<button type="button" class="lab-num' + (on ? ' lucky' : '') + '" data-action="num" data-zone="' + zone + '" data-num="' + n + '" ' +
          'aria-pressed="' + (on ? 'true' : 'false') + '" title="' + title + '">' +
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

    function zoneMetaText(zone) {
      var fixed = fixedOf(zone);
      var need = needOf(zone);
      var total = fixed.length + state.fill[zone];
      var meta;
      if (state.mode === 'dantuo') {
        meta = '胆码 ' + fixed.length + ' 个 · 拖码 ' + state.fill[zone] + ' 个 · 共 ' + total + ' 个';
      } else if (state.mode === 'budget') {
        meta = '固定 ' + fixed.length + ' 个 · 最多补 ' + state.fill[zone] + ' 个 · 共 ' + total + ' 个';
      } else {
        meta = '固定 ' + fixed.length + ' 个 · 随机补 ' + state.fill[zone] + ' 个 · 共 ' + total + ' 个';
      }
      meta += total < need ? '（还差 ' + (need - total) + ' 个）' : '（已满足至少 ' + need + ' 个）';
      return meta;
    }

    function zoneHtml(zone) {
      return '<div class="lab-zone" data-zone="' + zone + '">' +
        '<div class="lab-zone-head"><div class="lab-zone-title-wrap"><span class="lab-zone-title">' + esc(zoneLabel(zone)) + '</span>' +
          '<span class="lab-zone-meta">' + zoneMetaText(zone) + '</span></div></div>' +
        '<div class="lab-grid">' + gridHtml(zone) + '</div>' +
        chipsHtml(zone) +
      '</div>';
    }

    function fillField(zone) {
      var isBudget = state.mode === 'budget';
      var isDantuo = state.mode === 'dantuo';
      var label = isBudget ? '最多补' : (isDantuo ? '补拖码' : '随机补');
      var title = isBudget ? '预算内最多随机补几个，系统会自动缩减' : (isDantuo ? '从剩余号码中随机补几个作为拖码' : '从剩余号码中随机补几个');
      return '<label class="lab-field">' + esc(zoneLabel(zone)) + label +
        '<input type="number" min="0" max="' + maxFillOf(zone) + '" step="1" value="' + state.fill[zone] + '" data-action="fill" data-zone="' + zone + '" title="' + title + '">' +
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
        '<span class="lab-result-total">' + p.totalFront + '+' + p.totalBack + ' · ' + p.notes + ' 注 · ' + p.cost + ' 元</span></div>';
      var body;
      if (state.last.mode === 'dantuo') {
        body = '<div class="pick-note lab-note"><span class="idx">胆码</span>' +
          s.fixed.front.map(function (n) { return ball(n, 'f'); }).join('') +
          '<span class="sep-bar">|</span>' +
          s.fixed.back.map(function (n) { return ball(n, 'b'); }).join('') + '</div>' +
          '<div class="pick-note lab-note"><span class="idx">拖码</span>' +
          (s.fill.front.length ? s.fill.front.map(function (n) { return ball(n, 'f'); }).join('') : '<span class="hint">—</span>') +
          '<span class="sep-bar">|</span>' +
          (s.fill.back.length ? s.fill.back.map(function (n) { return ball(n, 'b'); }).join('') : '<span class="hint">—</span>') + '</div>';
      } else {
        body = '<div class="pick-note lab-note"><span class="idx">号码</span>' +
          s.front.map(function (n) { return ball(n, 'f'); }).join('') +
          '<span class="sep-bar">|</span>' +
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

    function syncControlValues(skipAction, skipZone) {
      ['front', 'back'].forEach(function (zone) {
        var skip = skipAction === 'fill' && skipZone === zone;
        var fill = rootEl.querySelector('input[data-action="fill"][data-zone="' + zone + '"]');
        var total = rootEl.querySelector('input[data-action="total"][data-zone="' + zone + '"]');
        if (fill) {
          if (!skip) fill.value = String(state.fill[zone]);
          if (fill.setAttribute) fill.setAttribute('max', String(maxFillOf(zone)));
        }
        if (total && !(skipAction === 'total' && skipZone === zone)) total.value = String(fixedOf(zone).length + state.fill[zone]);
      });
      var budget = rootEl.querySelector('input[data-action="budget"]');
      if (budget && skipAction !== 'budget') budget.value = String(state.budget);
    }

    function refreshComputed() {
      var p = plan();
      var summary = rootEl.querySelector('.lab-summary');
      if (summary) {
        summary.textContent = headline(p);
        summary.className = 'lab-summary' + (p.valid ? '' : ' invalid');
      }
      if (els && els.lines) {
        els.lines.innerHTML = summaryText(p).map(function (line) { return '<span>' + esc(line) + '</span>'; }).join('');
      }
      ['front', 'back'].forEach(function (zone) {
        var meta = rootEl.querySelector('.lab-zone[data-zone="' + zone + '"] .lab-zone-meta');
        if (meta) meta.textContent = zoneMetaText(zone);
      });
      if (els && els.result && state.last && signature() !== state.lastSignature) {
        clearLast();
        els.result.innerHTML = '<div class="lab-empty"><strong>参数已修改</strong><span>请重新生成号码。</span></div>';
      }
    }

    // 骨架只构建一次；之后固定号、模式、输入变化都只更新对应片段（不重建整页、不丢焦点）
    var els = null;

    function buildSkeleton() {
      var tabs = ['compound', 'dantuo', 'budget'].map(function (m) {
        return '<button type="button" id="labTab-' + m + '" data-action="mode" data-mode="' + m + '" class="lab-mode" role="tab" aria-controls="labPanel" aria-selected="false" tabindex="-1">' + modeLabel(m) + '</button>';
      }).join('');
      rootEl.innerHTML =
        '<div class="lab-card">' +
          '<div class="lab-head"><div><div class="lab-kicker">选号工作台</div><h3 class="lab-heading"></h3>' +
            '<p class="lab-intro"></p></div>' +
            '<div class="lab-mode-note"></div></div>' +
          '<div class="lab-modes" role="tablist" aria-label="选号买法">' + tabs + '</div>' +
          '<div class="lab-panel" id="labPanel" role="tabpanel" aria-labelledby="labTab-compound">' +
            '<div class="lab-zones"></div>' +
            '<div class="lab-spec-slot"></div>' +
            '<div class="lab-controls"></div>' +
            '<div class="lab-summary-lines" aria-live="polite"></div>' +
            '<div class="lab-result" aria-live="polite"></div>' +
            '<div class="lab-disclaimer">⚠️ 仅用于模拟选号与娱乐；固定号、随机补号、复式、胆拖、预算都只改变组合数量，不改变单注中奖概率，请理性参与。单次最多生成 ' + maxTickets + ' 注；超过时会提示减少补号或改用预算。</div>' +
          '</div>' +
        '</div>';
      els = {
        heading: rootEl.querySelector('.lab-heading'),
        intro: rootEl.querySelector('.lab-intro'),
        note: rootEl.querySelector('.lab-mode-note'),
        panel: rootEl.querySelector('.lab-panel'),
        zones: rootEl.querySelector('.lab-zones'),
        spec: rootEl.querySelector('.lab-spec-slot'),
        controls: rootEl.querySelector('.lab-controls'),
        lines: rootEl.querySelector('.lab-summary-lines'),
        result: rootEl.querySelector('.lab-result')
      };
    }

    function updateTexts() {
      if (!els) return;
      els.heading.textContent = headingText();
      els.intro.textContent = introText();
      els.note.textContent = hintForMode();
      var tabs = rootEl.querySelectorAll('[data-action="mode"]');
      for (var i = 0; i < tabs.length; i++) {
        var m = tabs[i].getAttribute('data-mode');
        var on = m === state.mode;
        tabs[i].classList.toggle('active', on);
        tabs[i].setAttribute('aria-selected', on ? 'true' : 'false');
        tabs[i].setAttribute('tabindex', on ? '0' : '-1');
        if (on && els.panel) els.panel.setAttribute('aria-labelledby', 'labTab-' + m);
      }
    }

    function updateResult() {
      if (!els) return;
      if (state.last && signature() === state.lastSignature) {
        els.result.innerHTML = resultHtml();
      } else if (!state.last) {
        els.result.innerHTML = '';
      }
    }

    // 结构（买法相关）：标题、模式页签、号码网格、生成规格、控件
    function renderStructure() {
      if (!els) buildSkeleton();
      var p = plan();
      els.zones.innerHTML = zoneHtml('front') + zoneHtml('back');
      els.spec.innerHTML = specHtml();
      els.controls.innerHTML = controlsHtml(p);
      updateTexts();
      refreshComputed();
    }

    // 局部更新：只重建号码网格与生成规格（固定号 / 清空时）
    function renderGrid() {
      if (!els) { renderStructure(); return; }
      els.zones.innerHTML = zoneHtml('front') + zoneHtml('back');
      els.spec.innerHTML = specHtml();
      updateTexts();
      syncControlValues();
      refreshComputed();
    }

    function focusNum(zone, n) {
      if (typeof document === 'undefined') return;
      var el = rootEl.querySelector('[data-action="num"][data-zone="' + zone + '"][data-num="' + n + '"]');
      if (el && el.focus) {
        try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (e2) { /* 忽略 */ } }
      }
    }

    function onFixed(zone, n) {
      var fixed = fixedOf(zone);
      var i = fixed.indexOf(n);
      if (i >= 0) {
        fixed.splice(i, 1);
      } else {
        if (state.mode === 'dantuo' && fixed.length >= needOf(zone)) {
          if (opts.toast) opts.toast(zoneLabel(zone) + '胆码已满 ' + needOf(zone) + ' 个；可填写「补拖码」增加拖码，更多固定号请改用复式模式', false);
          return;
        }
        if (fixed.length >= maxOf(zone)) {
          if (opts.toast) opts.toast(zoneLabel(zone) + '固定号已达上限', false);
          return;
        }
        fixed.push(n);
      }
      fixed.sort(function (a, b) { return a - b; });
      applyAutoFill(zone);
      clearLast();
      renderGrid();
      focusNum(zone, n);
    }

    function applyFill(zone, value) {
      var v = Number(value);
      if (!isFinite(v)) v = 0;
      state.autoFill[zone] = false;
      state.fill[zone] = Math.max(0, Math.min(maxFillOf(zone), Math.floor(v)));
    }

    function applyTotal(zone, value) {
      var v = Number(value);
      state.autoFill[zone] = false;
      if (!isFinite(v)) v = needOf(zone);
      v = Math.floor(v);
      var fixedCount = fixedOf(zone).length;
      var minTotal = Math.max(needOf(zone), fixedCount);
      var maxTotal = fixedCount + maxFillOf(zone);
      if (v < minTotal) v = minTotal;
      if (v > maxTotal) v = maxTotal;
      state.fill[zone] = Math.max(0, v - fixedCount);
      clampFill(zone);
    }

    function onFill(zone, value) {
      applyFill(zone, value);
      syncControlValues();
      refreshComputed();
    }

    function onTotal(zone, value) {
      applyTotal(zone, value);
      syncControlValues();
      refreshComputed();
    }

    function resetAll() {
      state.fixed = { front: [], back: [] };
      state.fill = { front: 0, back: 0 };
      state.autoFill = { front: true, back: true };
      clearLast();
      if (!els) { renderStructure(); return; }
      renderGrid();
      updateResult();
    }

    function applyBudget(value) {
      var v = Number(value);
      state.budget = isFinite(v) ? Math.max(2, Math.min(10000, v)) : 2;
    }

    function autoMinFill() {
      var changed = false;
      ['front', 'back'].forEach(function (zone) {
        if (state.fill[zone] !== minFillOf(zone)) changed = true;
        state.fill[zone] = minFillOf(zone);
        state.autoFill[zone] = true;
        clampFill(zone);
      });
      if (!changed) {
        if (opts.toast) opts.toast('当前已经是最少 ' + fNeed + '+' + bNeed + '；要更多号码请增加补号', true);
        return;
      }
      clearLast();
      if (!els) { renderStructure(); return; }
      syncControlValues();
      refreshComputed();
      if (opts.toast) opts.toast('已补到最少 ' + fNeed + '+' + bNeed + '，可继续增加补号', true);
    }

    function switchMode(next) {
      if (next === state.mode) return;
      var cleared = [];
      if (next === 'dantuo') {
        var over = [];
        ['front', 'back'].forEach(function (zone) {
          var fixedCount = state.fixed[zone].length;
          if (fixedCount > needOf(zone)) {
            over.push(zoneLabel(zone) + ' ' + fixedCount + ' 个（最多 ' + needOf(zone) + ' 个）');
          }
        });
        if (over.length) {
          if (opts.toast) opts.toast('切换胆拖前请先取消多余固定号：' + over.join('；') + '。已保留当前号码，不会自动删除。', false);
          return;
        }
        ['front', 'back'].forEach(function (zone) {
          var fixedCount = state.fixed[zone].length;
          if (fixedCount === needOf(zone) && state.fill[zone] > 0) {
            cleared.push(zoneLabel(zone) + ' ' + state.fill[zone] + ' 个补号');
            state.fill[zone] = 0;
            state.autoFill[zone] = true;
          }
        });
      }
      state.mode = next;
      ['front', 'back'].forEach(function (zone) {
        clampFill(zone);
      });
      clearLast();
      renderStructure();
      if (cleared.length && opts.toast) {
        opts.toast('已切换胆拖；' + cleared.join('、') + ' 因没有拖码位置已清空', false);
      }
    }

    function generate() {
      var active = typeof document !== 'undefined' ? document.activeElement : null;
      if (active && rootEl.contains(active)) {
        var action = active.getAttribute && active.getAttribute('data-action');
        var zone = active.getAttribute && active.getAttribute('data-zone');
        if (action === 'fill') applyFill(zone, active.value);
        else if (action === 'total') applyTotal(zone, active.value);
        else if (action === 'budget') applyBudget(active.value);
      }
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
      state.lastSignature = signature();
      updateResult();
      refreshComputed();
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
        if (state.mode === 'budget' && res.plan.capped) msg += '；已按预算或单次上限减少补号';
        opts.toast(msg, true);
      }
    }

    rootEl.addEventListener('click', function (ev) {
      if (ev.detail > 1) return; // 双击只处理第一次，避免“选中→又取消”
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
      if (closestAction(t, rootEl, 'clear')) resetAll();
    });

    rootEl.addEventListener('input', function (ev) {
      var t = ev.target;
      if (!t) return;
      var action = t.getAttribute('data-action');
      var zone = t.getAttribute('data-zone');
      if (action === 'fill') { applyFill(zone, t.value); syncControlValues('fill', zone); refreshComputed(); }
      else if (action === 'total') { applyTotal(zone, t.value); syncControlValues('total', zone); refreshComputed(); }
      else if (action === 'budget') { applyBudget(t.value); syncControlValues('budget'); refreshComputed(); }
    });

    rootEl.addEventListener('change', function (ev) {
      var t = ev.target;
      if (!t) return;
      var action = t.getAttribute('data-action');
      var zone = t.getAttribute('data-zone');
      if (action === 'total') onTotal(zone, t.value);
      else if (action === 'fill') onFill(zone, t.value);
      else if (action === 'budget') { applyBudget(t.value); syncControlValues(); refreshComputed(); }
      else if (action === 'strategy') { state.strategy = t.value; refreshComputed(); }
    });

    rootEl.addEventListener('keydown', function (ev) {
      var t = ev.target;
      var action = t && t.getAttribute && t.getAttribute('data-action');
      // 页签键盘操作：←/→/Home/End 切换买法（WAI-ARIA Tabs 模式）
      if (action === 'mode' && (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight' || ev.key === 'Home' || ev.key === 'End')) {
        ev.preventDefault();
        var order = ['compound', 'dantuo', 'budget'];
        var cur = order.indexOf(state.mode);
        var nxt = ev.key === 'Home' ? 0 : ev.key === 'End' ? order.length - 1
          : (cur + (ev.key === 'ArrowRight' ? 1 : -1) + order.length) % order.length;
        var targetMode = order[nxt];
        if (targetMode !== state.mode) switchMode(targetMode);
        if (state.mode === targetMode) {
          var targetBtn = rootEl.querySelector('[data-action="mode"][data-mode="' + targetMode + '"]');
          if (targetBtn && targetBtn.focus) {
            try { targetBtn.focus({ preventScroll: true }); } catch (e) { try { targetBtn.focus(); } catch (e2) { /* 忽略 */ } }
          }
        }
        return;
      }
      if (ev.key !== 'Enter') return;
      if (action === 'fill' || action === 'total' || action === 'budget') {
        ev.preventDefault();
        generate();
      }
    });

    renderStructure();
    return {
      clear: function () { resetAll(); },
      clearResult: function () {
        clearLast();
        if (!els) { renderStructure(); return; }
        updateResult();
        refreshComputed();
      },
      getSelection: function () { return selection(); }
    };
  }

  root.PickLab = { create: create };
})(typeof window !== 'undefined' ? window : this);
