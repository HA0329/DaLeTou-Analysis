/*
 * SsqCheck — 双色球中奖查询（6~20 红 + 1~16 蓝，6 常规奖级 + 福运奖）
 *
 * 与统计引擎解耦：只依赖 window.SSQ_CURRENT_ROWS（当前数据集）
 * 与 window.SsqShared 的输入解析 / 组合数工具。
 */
(function (root) {
  'use strict';

  var Shared = root.SsqShared;
  var pad2 = Shared.pad2, esc = Shared.esc, comb = Shared.comb;

  var PREFIX = Shared.PRIZE_PREFIX, BASE = Shared.PRIZE_BASE;
  var NAME = Shared.PRIZE_NAME, COND = Shared.PRIZE_COND;
  var FUYUN = Shared.FUYUN;

  var STORE_KEY = 'ssq_check_input_v1';
  var HISTORY_KEY = 'ssq_check_history_v1';
  var MAX_HISTORY = 8;

  function $(id) { return document.getElementById(id); }
  function prizeLevel(f, b) { return PREFIX[f + '+' + b] || 0; }
  function levelName(lv) { return lv === FUYUN.level ? FUYUN.name : NAME[lv]; }
  function levelCond(lv) { return lv === FUYUN.level ? FUYUN.cond : COND[lv]; }
  function levelBase(lv) { return lv === FUYUN.level ? FUYUN.base : BASE[lv]; }
  function numFmt(n) { return Number(n).toLocaleString('zh-CN'); }

  // 纯函数：按命中个数统计各奖级注数与固定奖金额
  function countByLevel(F, B, FD, BD, fuyun) {
    var hitF = F.filter(function (n) { return FD.indexOf(n) >= 0; });
    var hitB = B.filter(function (n) { return BD.indexOf(n) >= 0; });
    var mF = hitF.length, mB = hitB.length, nF = F.length, nB = B.length;
    var stat = {}, f, b;
    for (f = 0; f <= Shared.FRONT_PICK; f++) {
      for (b = 0; b <= Shared.BACK_PICK; b++) {
        var cnt = comb(mF, f) * comb(nF - mF, Shared.FRONT_PICK - f) *
          comb(mB, b) * comb(nB - mB, Shared.BACK_PICK - b);
        if (!cnt) continue;
        var lv = prizeLevel(f, b);
        if (fuyun && f === 3 && b === 0) lv = FUYUN.level;
        if (!lv) continue;
        stat[lv] = stat[lv] || { level: lv, combos: 0, money: 0 };
        stat[lv].combos += cnt;
        stat[lv].money += lv <= 2 ? 0 : cnt * levelBase(lv);
      }
    }
    var totalCombos = comb(nF, Shared.FRONT_PICK) * comb(nB, Shared.BACK_PICK);
    var covered = 0;
    Object.keys(stat).forEach(function (k) { covered += stat[k].combos; });
    return { stat: stat, mF: mF, mB: mB, hitF: hitF, hitB: hitB, totalCombos: totalCombos, covered: covered };
  }

  function loadStore(key, fallback) {
    try { var v = JSON.parse(localStorage.getItem(key) || 'null'); return v == null ? fallback : v; }
    catch (e) { return fallback; }
  }
  function saveStore(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* 忽略 */ } }

  function locate(rows, term) {
    var idx = 0;
    if (term) {
      idx = -1;
      for (var i = 0; i < rows.length; i++) if (rows[i][0] === term) { idx = i; break; }
      if (idx < 0) throw new Error('未找到期号 ' + term + '，请检查期号是否正确');
    }
    return { draw: rows[idx] };
  }

  function doCheck() {
    var out = $('ckResult');
    try {
      var rows = root.SSQ_CURRENT_ROWS || [];
      if (!rows.length) throw new Error('数据尚未加载完成，请稍后重试');
      var F = Shared.parseNumsInput($('ckFront').value, Shared.FRONT_MAX, Shared.FRONT_PICK, Shared.FRONT_MAX_PICK, '红球');
      var B = Shared.parseNumsInput($('ckBack').value, Shared.BACK_MAX, Shared.BACK_PICK, Shared.BACK_MAX_PICK, '蓝球');
      var term = $('ckTerm').value.trim();
      var loc = locate(rows, term);
      var draw = loc.draw, FD = draw[2], BD = draw[3];
      var pool = Number(draw[4]) || 0, sales = Number(draw[5]) || 0, prizes = draw[6] || [];

      var fuyun = prizes.some(function (p) { return String(p[0]).indexOf('福运奖') >= 0; });
      var res = countByLevel(F, B, FD, BD, fuyun);
      var hitF = res.hitF, hitB = res.hitB, mF = res.mF, mB = res.mB;
      var totalCombos = res.totalCombos;
      var cost = totalCombos * 2;
      var stat = res.stat;

      var html = '<div class="ck-box">';
      html += '<p><b>对照：第 ' + esc(draw[0]) + ' 期（' + esc(draw[1]) + '）</b>　开奖号码：' +
        FD.map(pad2).join(' ') + ' <span class="ck-sep">+</span> ' + BD.map(pad2).join(' ') + '</p>';
      html += '<p>你的红球命中 <b class="ck-hit">' + mF + '</b> 个：' + (hitF.length ? hitF.map(pad2).join(' ') : '—') +
        '；蓝球命中 <b class="ck-hit">' + mB + '</b> 个：' + (hitB.length ? hitB.map(pad2).join(' ') : '—') + '</p>';
      if (pool || sales) {
        html += '<p class="dim">' +
          (pool ? '开奖后奖池滚存 ' + (pool / 1e8).toFixed(2) + ' 亿元' : '') +
          (sales ? '；本期销量 ' + (sales / 1e8).toFixed(2) + ' 亿元' : '') + '</p>';
      }
      if (prizes.length) {
        html += '<p class="dim">📢 该期官方开奖公告：' + prizes.map(function (p) {
          var amt = p[2];
          return esc(p[0]) + ' 单注 ' + (amt > 0 ? (amt >= 10000 ? (amt / 10000).toFixed(1) + ' 万' : numFmt(amt) + ' 元') : '—') + ' × ' + numFmt(p[1]) + ' 注';
        }).join('；') + '</p>';
      }

      var keys = Object.keys(stat).map(Number).sort(function (a, b2) { return a - b2; });
      if (!keys.length) {
        html += '<p class="ck-miss"><b>很遗憾，未中奖。</b>共 ' + numFmt(totalCombos) + ' 注，投入 ' + numFmt(cost) + ' 元。</p>';
      } else {
        html += '<div class="table-wrap"><table class="rules-table"><thead><tr><th>奖级</th><th>中奖条件</th><th>注数</th><th>单注奖金</th><th>小计</th></tr></thead><tbody>';
        var fixedWin = 0, floatCombos = 0;
        keys.forEach(function (lv) {
          var s2 = stat[lv];
          if (lv <= 2) floatCombos += s2.combos; else fixedWin += s2.money;
          var per = lv <= 2 ? '浮动' : levelBase(lv) + ' 元';
          var sub = lv <= 2 ? s2.combos + ' 注' : numFmt(s2.money) + ' 元';
          html += '<tr><td>' + levelName(lv) + '</td><td>' + levelCond(lv) + '</td><td>' + numFmt(s2.combos) + '</td><td>' + per + '</td><td>' + sub + '</td></tr>';
        });
        html += '</tbody></table></div>';
        html += '<p><b>固定奖合计：' + numFmt(fixedWin) + ' 元</b>' +
          (floatCombos ? '；另有浮动奖 ' + numFmt(floatCombos) + ' 注（一/二等奖为浮动奖金，以当期官方开奖公告为准）' : '') + '</p>';
        html += '<p>投入 ' + numFmt(cost) + ' 元（' + numFmt(totalCombos) + ' 注）；固定奖收益 ' + numFmt(fixedWin) + ' 元' +
          (floatCombos ? '（浮动奖未计入）' : '') + '　→　' +
          (floatCombos ? '净收益待浮动奖确定' : (fixedWin >= cost
            ? '<span class="ck-win">净赚 ' + numFmt(fixedWin - cost) + ' 元 🎉</span>'
            : '<span class="ck-lose">净亏 ' + numFmt(cost - fixedWin) + ' 元</span>')) + '</p>';
      }
      html += '<p class="rules-note">按双色球现行规则判定：红球 33 选 6、蓝球 16 选 1；一、二等奖浮动，三至六等奖固定' +
        (fuyun ? '；该期执行特别规定，福运奖 3+0 单注 5 元' : '') +
        '。彩票开奖为独立随机事件，请理性购彩、量力而行。</p>';
      html += '</div>';
      out.innerHTML = html;

      if (term || F.length || B.length) {
        var hist = loadStore(HISTORY_KEY, []);
        var entry = { f: F.map(pad2).join(' '), b: B.map(pad2).join(' '), term: term, ts: Date.now(), lv: keys.length ? levelName(keys[0]) : '未中奖' };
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
        '<span class="ck-hist-meta">' + (h.term ? '第 ' + esc(h.term) + ' 期' : '最新一期') + ' · ' + esc(h.lv) + '</span></button>';
    }).join('') + '</div>';
    el.querySelectorAll('.ck-hist-item').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var h = hist[+btn.dataset.i];
        if (!h) return;
        $('ckFront').value = h.f;
        $('ckBack').value = h.b;
        $('ckTerm').value = h.term || '';
        doCheck();
      });
    });
  }

  function fillRandom() {
    var f = [], b = [], i;
    for (i = 1; i <= Shared.FRONT_MAX; i++) f.push(i);
    for (i = 1; i <= Shared.BACK_MAX; i++) b.push(i);
    $('ckFront').value = Shared.sampleUniform(f, Shared.FRONT_PICK).map(pad2).join(' ');
    $('ckBack').value = Shared.sampleUniform(b, Shared.BACK_PICK).map(pad2).join(' ');
    $('ckTerm').value = '';
    $('ckResult').innerHTML = '<p class="hint">已随机生成一注（6+1），点击「🎯 判定中奖」对照最新一期开奖。</p>';
  }

  function clearAll() {
    ['ckFront', 'ckBack', 'ckTerm'].forEach(function (id) { $(id).value = ''; });
    $('ckResult').innerHTML = '';
    saveStore(STORE_KEY, null);
  }

  function persistInput() {
    saveStore(STORE_KEY, { f: $('ckFront').value, b: $('ckBack').value, term: $('ckTerm').value });
  }

  function init() {
    var saved = loadStore(STORE_KEY, null);
    if (saved) {
      $('ckFront').value = saved.f || '';
      $('ckBack').value = saved.b || '';
      $('ckTerm').value = saved.term || '';
    }
    $('btnCheck').addEventListener('click', doCheck);
    $('btnCheckRandom').addEventListener('click', fillRandom);
    $('btnCheckClear').addEventListener('click', clearAll);
    ['ckFront', 'ckBack', 'ckTerm'].forEach(function (id) {
      $(id).addEventListener('keydown', function (e) { if (e.key === 'Enter') doCheck(); });
      $(id).addEventListener('change', persistInput);
    });
    renderHistory();
  }

  function fillTerm(term) {
    $('ckTerm').value = term;
    persistInput();
  }

  root.SsqCheck = {
    init: init, run: doCheck, fillTerm: fillTerm,
    countByLevel: countByLevel, levelName: levelName,
    RULES: { PREFIX: PREFIX, BASE: BASE, NAME: NAME, COND: COND, FUYUN: FUYUN }
  };
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
