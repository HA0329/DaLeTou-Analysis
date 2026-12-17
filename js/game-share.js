/*
 * GameShare — 把当前预测生成一张 1080×1350 的分享图（纯 Canvas，无外部依赖）
 *
 * 大乐透 / 双色球共用同一份绘制逻辑，品牌文字与各球位尺寸 / 间距来自 GameRules 的 share 配置。
 * js/dlt-share.js / js/ssq-share.js 只是绑定各自规则的薄包装，暴露 DltShare / SsqShare。
 *
 * 用法：
 *   DltShare.render(canvas, {
 *     nextIssue, latestIssue, latestDate, method, desc,
 *     front:[5], back:[2], topF:[6], topB:[3],
 *     tickets:[{f:[5],b:[2]}...], backtest:{...}|null,
 *     total, range, generatedAt
 *   });
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GameShare = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function create(G) {
  var S = G.share;

  var W = 1080, H = 1350;
  var SANS = '-apple-system,"PingFang SC","Noto Sans SC","Microsoft YaHei",sans-serif';
  var SERIF = SANS;
  var MONO = '"SF Mono","JetBrains Mono",ui-monospace,monospace';

  function pad2(n) { return String(n).length < 2 ? '0' + n : String(n); }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function ball(ctx, cx, cy, r, num, zone) {
    ctx.save();
    ctx.fillStyle = zone === 'b' ? '#245a9b' : '#d92b3a';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = '#fff';
    ctx.font = '700 ' + Math.round(r * 0.8) + 'px ' + SANS;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(pad2(num), cx, cy + r * 0.03);
  }

  function background(ctx) {
    // 浅灰底 + 白色报告卡
    ctx.fillStyle = '#f4f6f9';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#ffffff';
    roundRect(ctx, 40, 40, W - 80, H - 80, 8);
    ctx.fill();
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    roundRect(ctx, 40.5, 40.5, W - 81, H - 81, 8);
    ctx.stroke();

    // 深蓝品牌头
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(40, 190);
    ctx.lineTo(40, 48);
    ctx.arcTo(40, 40, 48, 40, 8);
    ctx.lineTo(W - 48, 40);
    ctx.arcTo(W - 40, 40, W - 40, 48, 8);
    ctx.lineTo(W - 40, 190);
    ctx.closePath();
    ctx.clip();
    var g = ctx.createLinearGradient(40, 40, W - 40, 210);
    g.addColorStop(0, '#0f2744');
    g.addColorStop(1, '#1f4e8c');
    ctx.fillStyle = g;
    ctx.fillRect(40, 40, W - 80, 150);
    ctx.restore();

    // 一条红色品牌线
    ctx.fillStyle = '#d92b3a';
    ctx.fillRect(40, 190, W - 80, 4);
  }

  function logo(ctx, x, y, r) {
    ctx.fillStyle = '#d92b3a';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.32)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(x, y, r - 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = '700 ' + Math.round(r * S.logoRatio) + 'px ' + SANS;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(S.logoChar, x, y + r * 0.06);
  }

  function statCard(ctx, x, y, w, h, label, value, sub) {
    ctx.fillStyle = '#f8fafc';
    roundRect(ctx, x, y, w, h, 6);
    ctx.fill();
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    roundRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 6);
    ctx.stroke();

    ctx.fillStyle = '#6b7280';
    ctx.font = '600 14px ' + SANS;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(label, x + 20, y + 18);

    ctx.fillStyle = '#1f2937';
    ctx.font = '700 ' + S.cardValueFont + 'px ' + SANS;
    ctx.fillText(value, x + 20, y + 44);

    if (sub) {
      ctx.fillStyle = '#94a3b8';
      ctx.font = '500 12.5px ' + SANS;
      ctx.fillText(sub, x + 20, y + 94);
    }
  }

  function wrapText(ctx, text, x, y, maxWidth, lineHeight, maxLines) {
    var chars = String(text || '').split('');
    var line = '', lines = 0;
    for (var i = 0; i < chars.length; i++) {
      var test = line + chars[i];
      if (ctx.measureText(test).width > maxWidth && line) {
        ctx.fillText(line, x, y + lines * lineHeight);
        lines++;
        line = chars[i];
        if (lines >= maxLines - 1) break;
      } else {
        line = test;
      }
    }
    if (line && lines < maxLines) ctx.fillText(line, x, y + lines * lineHeight);
  }

  function draw(canvas, d) {
    var ctx = canvas.getContext('2d');
    canvas.width = W;
    canvas.height = H;
    ctx.clearRect(0, 0, W, H);
    background(ctx);

    // 顶部品牌
    logo(ctx, 92, 100, 30);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 31px ' + SERIF;
    ctx.fillText(S.title, 140, 96);
    ctx.fillStyle = 'rgba(255,255,255,.62)';
    ctx.font = '600 13px ' + SANS;
    ctx.letterSpacing = '4px';
    ctx.fillText(S.sub, 140, 124);
    ctx.letterSpacing = '0px';

    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255,255,255,.55)';
    ctx.font = '700 13px ' + MONO;
    ctx.fillText('SHARE CARD', W - 90, 96);
    ctx.fillStyle = 'rgba(255,255,255,.45)';
    ctx.font = '500 13px ' + MONO;
    ctx.fillText(String(d.latestIssue || ''), W - 90, 124);

    // 分隔线
    ctx.strokeStyle = 'rgba(255,255,255,.18)';
    ctx.beginPath();
    ctx.moveTo(90, 158.5);
    ctx.lineTo(W - 90, 158.5);
    ctx.stroke();

    // 标题区
    ctx.textAlign = 'left';
    ctx.fillStyle = '#245a9b';
    ctx.font = '700 15px ' + SANS;
    ctx.letterSpacing = '5px';
    ctx.fillText('NEXT DRAW · 研究参考', 92, 230);
    ctx.letterSpacing = '0px';

    ctx.fillStyle = '#1f2937';
    ctx.font = '700 74px ' + SERIF;
    ctx.fillText('第 ' + d.nextIssue + ' 期', 90, 320);

    ctx.fillStyle = '#6b7280';
    ctx.font = '500 19px ' + SANS;
    ctx.fillText('基于第 ' + d.latestIssue + ' 期（' + d.latestDate + '）及此前 ' + d.total + ' 期开奖', 92, 364);

    // 方法标签
    ctx.fillStyle = '#fdecee';
    roundRect(ctx, 92, 396, 250, 42, 21);
    ctx.fill();
    ctx.strokeStyle = '#f3b6bc';
    roundRect(ctx, 92.5, 396.5, 249, 41, 21);
    ctx.stroke();
    ctx.fillStyle = '#b01f2c';
    ctx.font = '600 17px ' + SANS;
    ctx.fillText('方法 · ' + d.method, 114, 424);

    // 推荐组合
    ctx.fillStyle = '#6b7280';
    ctx.font = '600 13px ' + SANS;
    ctx.letterSpacing = '3px';
    ctx.fillText('PICK · 推荐组合', 92, 500);
    ctx.letterSpacing = '0px';

    var M = S.main;
    var y = 574, r = M.r, gap = M.gap;
    var lastFrontX = 94 + r + (G.front.pick - 1) * gap;
    for (var i = 0; i < d.front.length; i++) ball(ctx, 94 + r + i * gap, y, r, d.front[i], 'f');
    ctx.fillStyle = '#94a3b8';
    ctx.font = '300 ' + M.plusFont + 'px ' + SANS;
    ctx.textAlign = 'center';
    ctx.fillText('+', lastFrontX + M.plusDx, y + M.plusDy);
    for (var j = 0; j < d.back.length; j++) ball(ctx, lastFrontX + M.backDx + j * M.backGap, y, r, d.back[j], 'b');
    ctx.textAlign = 'left';

    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 14px ' + SANS;
    wrapText(ctx, d.desc || '', 92, 644, W - 184, 22, 2);

    // 评分 TOP
    ctx.fillStyle = '#6b7280';
    ctx.font = '600 13px ' + SANS;
    ctx.letterSpacing = '3px';
    ctx.fillText('SCORE · 评分靠前号码', 92, 708);
    ctx.letterSpacing = '0px';

    var T = S.top;
    var sy = 762, sr = T.r;
    for (var k = 0; k < d.topF.length; k++) ball(ctx, 94 + sr + k * T.gap, sy, sr, d.topF[k], 'f');
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '300 ' + T.barFont + 'px ' + SANS;
    ctx.fillText('|', T.barX, sy + T.barDy);
    for (var m = 0; m < d.topB.length; m++) ball(ctx, T.backX + sr + m * T.gap, sy, sr, d.topB[m], 'b');

    // 回测数据
    var bt = d.backtest;
    var cw = 288, cgap = 24, cy = 846, ch = 126;
    statCard(ctx, 92, cy, cw, ch, '回测中奖率', bt ? (bt.winRate * 100).toFixed(1) + '%' : '未回测', bt ? '近 ' + bt.periods + ' 期 · ' + bt.trials + ' 注/期' : '点击「历史回测」生成');
    statCard(ctx, 92 + cw + cgap, cy, cw, ch, '纯随机基准', bt ? (bt.baseline * 100).toFixed(1) + '%' : '—', bt ? '同注数随机对照' : '点击「历史回测」生成');
    statCard(ctx, 92 + (cw + cgap) * 2, cy, cw, ch, '平均固定奖', bt ? bt.avgPrize.toFixed(1) + ' 元' : '—', bt ? '每注期望（仅固定奖）' : '不含浮动奖');

    // 其他两注
    ctx.fillStyle = '#6b7280';
    ctx.font = '600 13px ' + SANS;
    ctx.letterSpacing = '3px';
    ctx.fillText('OTHER TICKETS · 另外两注', 92, 1040);
    ctx.letterSpacing = '0px';

    var O = S.other;
    var oy = 1098, or = O.r;
    (d.tickets || []).slice(1, 3).forEach(function (t, idx) {
      var rowY = oy + idx * 58;
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 13px ' + MONO;
      ctx.fillText('0' + (idx + 2), 92, rowY + 7);
      for (var p = 0; p < t.f.length; p++) ball(ctx, O.x0 + or + p * O.gap, rowY, or, t.f[p], 'f');
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '300 ' + O.plusFont + 'px ' + SANS;
      ctx.fillText('+', 420, rowY + O.plusDy);
      for (var q = 0; q < t.b.length; q++) ball(ctx, O.backX + or + q * O.backGap, rowY, or, t.b[q], 'b');
    });

    // 底部
    ctx.strokeStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.moveTo(92, 1216.5);
    ctx.lineTo(W - 92, 1216.5);
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#6b7280';
    ctx.font = '500 15px ' + SANS;
    ctx.fillText('历史数据不构成预测 · 开奖为独立随机事件 · 请理性购彩', 92, 1256);

    ctx.fillStyle = '#245a9b';
    ctx.font = '600 14px ' + MONO;
    ctx.fillText('github.com/HA0329/DaLeTou-Analysis', 92, 1286);

    var time = new Date(d.generatedAt || Date.now());
    ctx.textAlign = 'right';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 13px ' + MONO;
    ctx.fillText('生成于 ' + time.getFullYear() + '-' + pad2(time.getMonth() + 1) + '-' + pad2(time.getDate()) + ' ' +
      pad2(time.getHours()) + ':' + pad2(time.getMinutes()), W - 92, 1286);
    ctx.textAlign = 'left';
  }

  return { render: draw, WIDTH: W, HEIGHT: H };
  }

  return { create: create };
});
