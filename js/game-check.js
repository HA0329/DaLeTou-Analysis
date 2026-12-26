/*
 * GameCheck — 中奖查询（按 GameRules 规则判定，支持复式；大乐透另支持追加 / 8 亿升级档，双色球另支持福运奖）
 *
 * 与统计引擎解耦：只依赖 root[GAME.globals.currentRows]（当前数据集，含在线更新后的数据）
 * 与对应 Shared 的输入解析 / 组合数工具。js/dlt-check.js / js/ssq-check.js 只负责绑定 Shared。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else root.GameCheck = factory(root);
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this), function (root) {
  'use strict';

  function create(Shared) {
    var GAME = Shared.GAME;
    function appendToggleEl() { return GAME.appendToggleId ? $(GAME.appendToggleId) : null; }
    var pad2 = Shared.pad2, esc = Shared.esc, comb = Shared.comb;
    var FRONT_MAX = Shared.FRONT_MAX, BACK_MAX = Shared.BACK_MAX;
    var FRONT_PICK = Shared.FRONT_PICK, BACK_PICK = Shared.BACK_PICK;
    var PREFIX = Shared.PRIZE_PREFIX, BASE = Shared.PRIZE_BASE;
    var NAME = Shared.PRIZE_NAME, COND = Shared.PRIZE_COND;
    var FUYUN = GAME.fuyun || null;
    var FRONT_LABEL = GAME.front.label, BACK_LABEL = GAME.back.label;

    var STORE_KEY = GAME.id + '_check_input_v1';
    var HISTORY_KEY = GAME.id + '_check_history_v1';
    var MAX_HISTORY = 8;

    function $(id) { return document.getElementById(id); }
    function prizeLevel(f, b) { return PREFIX[f + '+' + b] || 0; }
    function levelName(lv) { return FUYUN && lv === FUYUN.level ? FUYUN.name : NAME[lv]; }
    function levelCond(lv) { return FUYUN && lv === FUYUN.level ? FUYUN.cond : COND[lv]; }
    function numFmt(n) { return Number(n).toLocaleString('zh-CN'); }

    // 纯函数：按命中个数统计各奖级注数与固定奖金额（不依赖 DOM，便于单测）
    // flag：大乐透为「该期固定奖是否按 8 亿升级档兑付」，双色球为「该期是否执行福运奖特别规定」
    function countByLevel(F, B, FD, BD, flag) {
      var hitF = F.filter(function (n) { return FD.indexOf(n) >= 0; });
      var hitB = B.filter(function (n) { return BD.indexOf(n) >= 0; });
      var mF = hitF.length, mB = hitB.length, nF = F.length, nB = B.length;
      var stat = {}, f, b;
      for (f = 0; f <= FRONT_PICK; f++) {
        for (b = 0; b <= BACK_PICK; b++) {
          var cnt = comb(mF, f) * comb(nF - mF, FRONT_PICK - f) *
            comb(mB, b) * comb(nB - mB, BACK_PICK - b);
          if (!cnt) continue;
          var lv = prizeLevel(f, b);
          if (FUYUN && flag && (f + '+' + b) === FUYUN.cond) lv = FUYUN.level;
          if (!lv) continue;
          stat[lv] = stat[lv] || { level: lv, combos: 0, money: 0 };
          stat[lv].combos += cnt;
          stat[lv].money += lv <= 2 ? 0 : cnt * Shared.prizeFixedMoney(lv, flag);
        }
      }
      var totalCombos = comb(nF, FRONT_PICK) * comb(nB, BACK_PICK);
      var covered = 0;
      Object.keys(stat).forEach(function (k) { covered += stat[k].combos; });
      return { stat: stat, mF: mF, mB: mB, hitF: hitF, hitB: hitB, totalCombos: totalCombos, covered: covered };
    }

    // 纯函数：未中奖时「差一点」——还差几个号码才能摸到最低奖级（枚举 f≥mF, b≥mB 取最小 need）
    // flag 同 countByLevel（大乐透 8 亿升级档 / 双色球福运奖）；已中奖、已超上限或无可能时返回 null
    function nearestMiss(mF, mB, flag) {
      if (mF > FRONT_PICK || mB > BACK_PICK) return null;
      var best = 99, opts = [], f, b;
      for (f = mF; f <= FRONT_PICK; f++) {
        for (b = mB; b <= BACK_PICK; b++) {
          var need = (f - mF) + (b - mB);
          if (!need) continue;
          var lv = prizeLevel(f, b);
          if (FUYUN && flag && (f + '+' + b) === FUYUN.cond) lv = FUYUN.level;
          if (!lv) continue;
          if (need < best) { best = need; opts = []; }
          if (need === best) {
            opts.push({
              addF: f - mF, addB: b - mB, f: f, b: b, level: lv,
              name: levelName(lv), cond: levelCond(lv),
              fixed: lv <= 2 ? 0 : Shared.prizeFixedMoney(lv, flag)
            });
          }
        }
      }
      return best === 99 ? null : { need: best, options: opts };
    }

    function loadStore(key, fallback) {
      try { var v = JSON.parse(localStorage.getItem(key) || 'null'); return v == null ? fallback : v; }
      catch (e) { return fallback; }
    }
    function saveStore(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* 忽略 */ } }

    // 找出目标期次；奖池时点与档位统一由 Shared.buildDrawContext 计算
    function locate(rows, term) {
      var ctx = Shared.buildDrawContext(rows, term || 0);
      if (!ctx) throw new Error('未找到期号 ' + term + '，请检查期号是否正确');
      return { draw: ctx.draw, ctx: ctx };
    }

    function doCheck() {
      var out = $('ckResult');
      try {
        var rows = root[GAME.globals.currentRows] || [];
        if (!rows.length) throw new Error('数据尚未加载完成，请稍后重试');
        var F = Shared.parseNumsInput($('ckFront').value, FRONT_MAX, FRONT_PICK, Shared.FRONT_MAX_PICK, FRONT_LABEL);
        var B = Shared.parseNumsInput($('ckBack').value, BACK_MAX, BACK_PICK, Shared.BACK_MAX_PICK, BACK_LABEL);
        var term = $('ckTerm').value.trim();
        var appendEl = appendToggleEl();
        var append = !!(appendEl && appendEl.checked);
        var loc = locate(rows, term);
        var ctx = loc.ctx;
        var draw = loc.draw, FD = draw[2], BD = draw[3];
        var pool = ctx.afterPool, sales = ctx.sales, prizes = draw[6] || [];

        // 大乐透：2026 新规 + 8 亿升级档；双色球：以当期公告是否列出福运奖为准
        var isNewRule = GAME.newRuleDate ? ctx.isNewRule : false;
        var upgraded = GAME.newRuleDate ? ctx.upgraded : false;
        var fuyun = FUYUN ? ctx.fuyun : false;
        var nextIssue = ctx.nextIssue;

        var res = countByLevel(F, B, FD, BD, GAME.newRuleDate ? (upgraded && isNewRule) : fuyun);
        var hitF = res.hitF, hitB = res.hitB, mF = res.mF, mB = res.mB;
        var totalCombos = res.totalCombos;
        var cost = totalCombos * (GAME.price + (append ? 1 : 0));
        var stat = res.stat;

        var keys = Object.keys(stat).map(Number).sort(function (a, b2) { return a - b2; });
        var fixedWin = 0, floatCombos = 0;
        keys.forEach(function (lv) {
          if (lv <= 2) floatCombos += stat[lv].combos; else fixedWin += stat[lv].money;
        });

        var html = '<div class="ck-box">';

        // ① 结论先行：最上面一行直接回答「中了没 / 中了什么 / 赚了还是亏了」
        if (!keys.length) {
          html += '<div class="ck-verdict ck-verdict-lose">' +
            '<span class="ck-v-badge">未中奖</span>' +
            '<span class="ck-v-main"><b>很遗憾，这注没有中奖</b>' +
            '<span>最佳命中 ' + mF + '+' + mB + ' · ' + numFmt(totalCombos) + ' 注 · 投入 ' + numFmt(cost) + ' 元</span></span></div>';
        } else {
          var lvLabels = keys.map(function (lv) {
            var n = stat[lv].combos;
            return levelName(lv) + (n > 1 ? ' × ' + numFmt(n) + ' 注' : '');
          }).join('、');
          var gainText;
          if (floatCombos) gainText = '固定奖 ' + numFmt(fixedWin) + ' 元 + 浮动奖 ' + numFmt(floatCombos) + ' 注（以公告为准）';
          else if (fixedWin >= cost) gainText = '固定奖 ' + numFmt(fixedWin) + ' 元 · 净赚 ' + numFmt(fixedWin - cost) + ' 元';
          else gainText = '固定奖 ' + numFmt(fixedWin) + ' 元 · 净亏 ' + numFmt(cost - fixedWin) + ' 元';
          html += '<div class="ck-verdict ck-verdict-win">' +
            '<span class="ck-v-badge">中奖</span>' +
            '<span class="ck-v-main"><b>' + lvLabels + '</b>' +
            '<span>投入 ' + numFmt(cost) + ' 元 · ' + gainText + '</span></span></div>';
        }

        // ② 对照哪一期、开奖号码是什么、各自命中几个
        html += '<p class="ck-against"><b>第 ' + esc(draw[0]) + ' 期（' + esc(draw[1]) + '）开奖</b>　' +
          FD.map(pad2).join(' ') + ' <span class="ck-sep">+</span> ' + BD.map(pad2).join(' ') + '</p>' +
          '<p class="ck-hitline">你的' + FRONT_LABEL + '命中 <b class="ck-hit">' + mF + '</b> 个：' + (hitF.length ? hitF.map(pad2).join(' ') : '—') +
          '　' + BACK_LABEL + '命中 <b class="ck-hit">' + mB + '</b> 个：' + (hitB.length ? hitB.map(pad2).join(' ') : '—') + '</p>';

        // ③ 未中奖 → 「差一点」；中奖 → 奖级明细
        if (!keys.length) {
          // 「差一点」：还差几个号能摸到最低奖级（按同一 flag 判定，升级档 / 福运奖同步）
          var flag = GAME.newRuleDate ? (upgraded && isNewRule) : fuyun;
          var nm = nearestMiss(mF, mB, flag);
          if (nm) {
            var optText = nm.options.map(function (o) {
              var add = o.addF && o.addB ? ('再中 ' + o.addF + ' 个' + FRONT_LABEL + ' + ' + o.addB + ' 个' + BACK_LABEL)
                : o.addF ? ('再中 ' + o.addF + ' 个' + FRONT_LABEL) : ('再中 ' + o.addB + ' 个' + BACK_LABEL);
              return add + ' → 命中 ' + o.f + '+' + o.b + ' ' + o.name + (o.fixed ? '（' + numFmt(o.fixed) + ' 元）' : '（浮动奖金）');
            });
            html += '<p class="ck-near"><b>💡 差一点：</b>只差 ' + nm.need + ' 个号——' + optText.join('；或 ') + '。</p>';
          }
        } else {
          html += '<details class="ck-more" open><summary>奖级明细（' + keys.length + ' 个奖级）</summary>';
          // 包一层 .table-wrap：大复式会命中多个奖级、列宽叠加，窄屏下需要横向滚动，避免把整个面板撑宽。
          html += '<div class="table-wrap"><table class="rules-table"><thead><tr><th>奖级</th><th>中奖条件</th><th>注数</th><th>单注奖金</th><th>小计</th></tr></thead><tbody>';
          keys.forEach(function (lv) {
            var s2 = stat[lv];
            var per = lv <= 2
              ? (append ? '浮动 ×1.8（追加）' : '浮动')
              : Shared.prizeFixedMoney(lv, GAME.newRuleDate && upgraded) + ' 元';
            var sub = lv <= 2 ? s2.combos + ' 注' : numFmt(s2.money) + ' 元';
            html += '<tr><td>' + levelName(lv) + '</td><td>' + levelCond(lv) + '</td><td>' + numFmt(s2.combos) + '</td><td>' + per + '</td><td>' + sub + '</td></tr>';
          });
          html += '</tbody></table></div>';
          html += '<p><b>固定奖合计：' + numFmt(fixedWin) + ' 元</b>' +
            (floatCombos ? '；另有浮动奖 ' + numFmt(floatCombos) + ' 注（一/二等奖为浮动奖金，以当期官方开奖公告为准' +
              (append ? '；单注最高 1800 万' : (GAME.newRuleDate ? '；单注最高 1000 万' : '')) + '）' : '') + '</p>';
          html += '</details>';
        }

        // ④ 奖池 / 销量 / 官方公告等背景信息：折叠收起，想看再展开
        var more = '';
        if (GAME.newRuleDate) {
          if (ctx.prePool || pool || sales) {
            more += '<p class="dim">该期（第 ' + esc(draw[0]) + ' 期）开奖前奖池 ' + (ctx.prePool / 1e8).toFixed(2) + ' 亿元' +
              (isNewRule ? (upgraded ? '（≥8亿，固定奖按升级档兑付）' : '（&lt;8亿，按基本档兑付）') : '') +
              (pool ? '；开奖后滚存 ' + (pool / 1e8).toFixed(2) + ' 亿元，即第 ' + nextIssue + ' 期开奖前奖池' +
                (isNewRule ? (pool >= Shared.EIGHT_YI ? '（≥8亿，按升级档）' : '（&lt;8亿，按基本档）') : '') : '') +
              (sales ? '；本期销量 ' + (sales / 1e8).toFixed(2) + ' 亿元' : '') + '</p>';
          }
          if (!isNewRule) {
            more += '<p class="warn-note">⚠️ 该期开奖早于 ' + Shared.NEW_RULE_DATE + '，适用旧规则（9 奖级），此处按 2026 新规 7 奖级判定，结果仅供参考。</p>';
          }
        } else if (pool || sales) {
          more += '<p class="dim">' +
            (pool ? '开奖后奖池滚存 ' + (pool / 1e8).toFixed(2) + ' 亿元' : '') +
            (sales ? '；本期销量 ' + (sales / 1e8).toFixed(2) + ' 亿元' : '') + '</p>';
        }
        if (prizes.length) {
          more += '<p class="dim">📢 该期官方开奖公告：' + prizes.map(function (p) {
            var amt = p[2];
            return esc(p[0]) + ' 单注 ' + (amt > 0 ? (amt >= 10000 ? (amt / 10000).toFixed(1) + ' 万' : numFmt(amt) + ' 元') : '—') + ' × ' + numFmt(p[1]) + ' 注';
          }).join('；') + '</p>';
        }
        if (more) html += '<details class="ck-more"><summary>本期奖池 / 销量 / 官方公告</summary>' + more + '</details>';

        if (GAME.newRuleDate) {
          html += '<p class="rules-note">按 2026 年 2 月 2 日起施行的新规判定（9 奖级 → 7 奖级）。彩票开奖为独立随机事件，请理性购彩、量力而行。</p>';
        } else {
          html += '<p class="rules-note">按' + GAME.name + '现行规则判定：' + FRONT_LABEL + ' ' + FRONT_MAX + ' 选 ' + FRONT_PICK + '、' + BACK_LABEL + ' ' + BACK_MAX + ' 选 ' + BACK_PICK + '；一、二等奖浮动，三至六等奖固定' +
            (fuyun ? '；该期执行特别规定，福运奖 3+0 单注 5 元' : '') +
            '。彩票开奖为独立随机事件，请理性购彩、量力而行。</p>';
        }
        html += '</div>';
        out.innerHTML = html;

        // 记录查询历史（最近 8 条）
        if (term || F.length || B.length) {
          var hist = loadStore(HISTORY_KEY, []);
          var entry = { f: F.map(pad2).join(' '), b: B.map(pad2).join(' '), term: term, ts: Date.now(), lv: keys.length ? levelName(keys[0]) : '未中奖' };
          if (appendEl) entry.append = append;
          hist = hist.filter(function (h) { return !(h.f === entry.f && h.b === entry.b && h.term === entry.term); });
          hist.unshift(entry);
          saveStore(HISTORY_KEY, hist.slice(0, MAX_HISTORY));
          renderHistory();
        }
      } catch (e) {
        out.innerHTML = '<p class="ck-error">⚠️ ' + esc(e.message) + '</p>';
      }
    }

    function renderHistory() {
      var el = $('ckHistory');
      if (!el) return;
      var hist = loadStore(HISTORY_KEY, []);
      if (!hist.length) { el.innerHTML = '<p class="hint">暂无查询记录。输入号码并判定后会自动记录最近 8 次。</p>'; return; }
      el.innerHTML = '<div class="ck-hist">' + hist.map(function (h, i) {
        return '<button class="ck-hist-item" data-i="' + i + '" title="点击回填该次查询">' +
          '<span class="ck-hist-num">' + esc(h.f) + ' <span class="ck-sep">+</span> ' + esc(h.b) + '</span>' +
          '<span class="ck-hist-meta">' + (h.term ? '第 ' + esc(h.term) + ' 期' : '最新一期') + (h.append ? ' · 追加' : '') + ' · ' + esc(h.lv) + '</span></button>';
      }).join('') + '</div>';
      el.querySelectorAll('.ck-hist-item').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var h = hist[+btn.dataset.i];
          if (!h) return;
          $('ckFront').value = h.f;
          $('ckBack').value = h.b;
          $('ckTerm').value = h.term || '';
          if (appendToggleEl()) appendToggleEl().checked = !!h.append;
          persistInput();
          doCheck();
        });
      });
    }

    function fillRandom() {
      var f = [], b = [], i;
      for (i = 1; i <= FRONT_MAX; i++) f.push(i);
      for (i = 1; i <= BACK_MAX; i++) b.push(i);
      $('ckFront').value = Shared.sampleUniform(f, FRONT_PICK).map(pad2).join(' ');
      $('ckBack').value = Shared.sampleUniform(b, BACK_PICK).map(pad2).join(' ');
      $('ckTerm').value = '';
      $('ckResult').innerHTML = '<p class="hint">已随机生成一注（' + FRONT_PICK + '+' + BACK_PICK + '），点击「🎯 判定中奖」对照最新一期开奖。</p>';
    }

    function clearAll() {
      ['ckFront', 'ckBack', 'ckTerm'].forEach(function (id) { $(id).value = ''; });
      if (appendToggleEl()) appendToggleEl().checked = false;
      $('ckResult').innerHTML = '';
      saveStore(STORE_KEY, null);
    }

    function persistInput() {
      var data = { f: $('ckFront').value, b: $('ckBack').value, term: $('ckTerm').value };
      if (appendToggleEl()) data.append = appendToggleEl().checked;
      saveStore(STORE_KEY, data);
    }

    function init() {
      var saved = loadStore(STORE_KEY, null);
      if (saved) {
        $('ckFront').value = saved.f || '';
        $('ckBack').value = saved.b || '';
        $('ckTerm').value = saved.term || '';
        if (appendToggleEl()) appendToggleEl().checked = !!saved.append;
      }
      $('btnCheck').addEventListener('click', doCheck);
      $('btnCheckRandom').addEventListener('click', fillRandom);
      $('btnCheckClear').addEventListener('click', clearAll);
      ['ckFront', 'ckBack', 'ckTerm'].forEach(function (id) {
        $(id).addEventListener('keydown', function (e) { if (e.key === 'Enter') doCheck(); });
        $(id).addEventListener('change', persistInput);
      });
      if (appendToggleEl()) appendToggleEl().addEventListener('change', persistInput);
      renderHistory();
    }

    // 供开奖记录「点击期号」调用：填入期号并跳到查询区
    function fillTerm(term) {
      $('ckTerm').value = term;
      persistInput();
    }

    var RULES = { PREFIX: PREFIX, BASE: BASE, NAME: NAME, COND: COND };
    if (Shared.PRIZE_UP) RULES.UP = Shared.PRIZE_UP;
    if (FUYUN) RULES.FUYUN = FUYUN;

    return {
      init: init, run: doCheck, fillTerm: fillTerm,
      // 供单元测试使用（纯计算，无 DOM 依赖）
      countByLevel: countByLevel, nearestMiss: nearestMiss, levelName: levelName,
      RULES: RULES
    };
  }

  return { create: create };
});
