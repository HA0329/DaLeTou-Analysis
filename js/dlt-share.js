/*
 * DltShare — 把当前预测生成一张 1080×1350 的分享图（纯 Canvas，无外部依赖）
 *
 * 用法：
 *   DltShare.render(canvas, {
 *     nextIssue, latestIssue, latestDate, method, desc,
 *     front:[5], back:[2], topF:[6], topB:[3],
 *     tickets:[{f:[5],b:[2]}...], backtest:{...}|null,
 *     total, range, generatedAt
 *   });
 */
(function (root) {
  'use strict';

  var W = 1080, H = 1350;
  var SANS = '-apple-system,"PingFang SC","Noto Sans SC","Microsoft YaHei",sans-serif';
  var SERIF = '"Songti SC","Noto Serif SC","Source Han Serif SC",STSong,serif';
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
    var g = ctx.createRadialGradient(cx - r * 0.32, cy - r * 0.38, r * 0.12, cx, cy, r * 1.02);
    if (zone === 'b') {
      g.addColorStop(0, '#b9d3f8');
      g.addColorStop(0.42, '#3b6fbe');
      g.addColorStop(1, '#12325c');
    } else {
      g.addColorStop(0, '#ffb3a6');
      g.addColorStop(0.42, '#e23a3c');
      g.addColorStop(1, '#8f0a1e');
    }
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.45)';
    ctx.shadowBlur = r * 0.45;
    ctx.shadowOffsetY = r * 0.18;
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = 'rgba(255,255,255,.28)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 0.6, 0, Math.PI * 2);
    ctx.stroke();

    // 高光
    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.ellipse(cx - r * 0.28, cy - r * 0.42, r * 0.34, r * 0.18, -0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = '#fff';
    ctx.font = '700 ' + Math.round(r * 0.82) + 'px ' + SANS;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,.28)';
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = 2;
    ctx.fillText(pad2(num), cx, cy + r * 0.04);
    ctx.shadowColor = 'transparent';
  }

  function background(ctx) {
    ctx.fillStyle = '#14100d';
    ctx.fillRect(0, 0, W, H);

    var red = ctx.createRadialGradient(920, 40, 0, 920, 40, 720);
    red.addColorStop(0, 'rgba(200,16,46,.42)');
    red.addColorStop(0.55, 'rgba(200,16,46,.10)');
    red.addColorStop(1, 'rgba(200,16,46,0)');
    ctx.fillStyle = red;
    ctx.fillRect(0, 0, W, H);

    var gold = ctx.createRadialGradient(60, 1290, 0, 60, 1290, 560);
    gold.addColorStop(0, 'rgba(176,131,64,.16)');
    gold.addColorStop(1, 'rgba(176,131,64,0)');
    ctx.fillStyle = gold;
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,.035)';
    ctx.lineWidth = 1;
    for (var x = 0; x <= W; x += 60) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    for (var y = 0; y <= H; y += 60) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    ctx.restore();

    // 外框
    ctx.strokeStyle = 'rgba(246,240,228,.18)';
    ctx.lineWidth = 1;
    ctx.strokeRect(28.5, 28.5, W - 57, H - 57);
    ctx.strokeStyle = 'rgba(176,131,64,.35)';
    ctx.strokeRect(40.5, 40.5, W - 81, H - 81);

    // 大号水印
    ctx.save();
    ctx.globalAlpha = 0.032;
    ctx.fillStyle = '#fff';
    ctx.font = '800 300px ' + MONO;
    ctx.textAlign = 'right';
    ctx.fillText('35+12', W - 16, H - 34);
    ctx.restore();
  }

  function logo(ctx, x, y, r) {
    var g = ctx.createLinearGradient(x - r, y - r, x + r, y + r);
    g.addColorStop(0, '#e2383c');
    g.addColorStop(1, '#9d0a22');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(240,217,168,.6)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(x, y, r - 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = '700 ' + Math.round(r * 1.05) + 'px ' + SERIF;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('7', x, y + r * 0.08);
  }

  function statCard(ctx, x, y, w, h, label, value, sub) {
    ctx.fillStyle = 'rgba(255,255,255,.045)';
    roundRect(ctx, x, y, w, h, 16);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.10)';
    ctx.lineWidth = 1;
    roundRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 16);
    ctx.stroke();

    ctx.fillStyle = 'rgba(246,240,228,.48)';
    ctx.font = '600 15px ' + SANS;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(label, x + 22, y + 20);

    ctx.fillStyle = '#f6f0e4';
    ctx.font = '700 40px ' + SANS;
    ctx.fillText(value, x + 22, y + 48);

    if (sub) {
      ctx.fillStyle = 'rgba(246,240,228,.42)';
      ctx.font = '500 13px ' + SANS;
      ctx.fillText(sub, x + 22, y + 98);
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
    ctx.fillStyle = '#f6f0e4';
    ctx.font = '700 31px ' + SERIF;
    ctx.fillText('大乐透数据实验室', 140, 96);
    ctx.fillStyle = 'rgba(246,240,228,.46)';
    ctx.font = '600 13px ' + SANS;
    ctx.letterSpacing = '4px';
    ctx.fillText('DLT DATA STUDIO · 历史开奖数据分析', 140, 124);
    ctx.letterSpacing = '0px';

    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(211,167,101,.9)';
    ctx.font = '700 13px ' + MONO;
    ctx.fillText('SHARE CARD', W - 90, 96);
    ctx.fillStyle = 'rgba(246,240,228,.36)';
    ctx.font = '500 13px ' + MONO;
    ctx.fillText(String(d.latestIssue || ''), W - 90, 124);

    // 分隔线
    ctx.strokeStyle = 'rgba(255,255,255,.10)';
    ctx.beginPath();
    ctx.moveTo(90, 158.5);
    ctx.lineTo(W - 90, 158.5);
    ctx.stroke();

    // 标题区
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(211,167,101,.95)';
    ctx.font = '700 15px ' + SANS;
    ctx.letterSpacing = '5px';
    ctx.fillText('NEXT DRAW · 研究参考', 92, 220);
    ctx.letterSpacing = '0px';

    ctx.fillStyle = '#f6f0e4';
    ctx.font = '700 78px ' + SERIF;
    ctx.fillText('第 ' + d.nextIssue + ' 期', 90, 312);

    ctx.fillStyle = 'rgba(246,240,228,.55)';
    ctx.font = '500 19px ' + SANS;
    ctx.fillText('基于第 ' + d.latestIssue + ' 期（' + d.latestDate + '）及此前 ' + d.total + ' 期开奖', 92, 356);

    // 方法标签
    ctx.fillStyle = 'rgba(200,16,46,.22)';
    roundRect(ctx, 92, 388, 250, 42, 21);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,92,85,.35)';
    roundRect(ctx, 92.5, 388.5, 249, 41, 21);
    ctx.stroke();
    ctx.fillStyle = '#ffb3ae';
    ctx.font = '600 17px ' + SANS;
    ctx.fillText('方法 · ' + d.method, 114, 416);

    // 推荐组合
    ctx.fillStyle = 'rgba(246,240,228,.42)';
    ctx.font = '600 13px ' + SANS;
    ctx.letterSpacing = '3px';
    ctx.fillText('PICK · 推荐组合', 92, 492);
    ctx.letterSpacing = '0px';

    var y = 566, r = 42, gap = 96;
    for (var i = 0; i < d.front.length; i++) ball(ctx, 94 + r + i * gap, y, r, d.front[i], 'f');
    ctx.fillStyle = 'rgba(246,240,228,.35)';
    ctx.font = '300 44px ' + SANS;
    ctx.textAlign = 'center';
    ctx.fillText('+', 94 + r + 4 * gap + 52, y + 14);
    for (var j = 0; j < d.back.length; j++) ball(ctx, 94 + r + 4 * gap + 108 + j * 92, y, r, d.back[j], 'b');
    ctx.textAlign = 'left';

    ctx.fillStyle = 'rgba(246,240,228,.32)';
    ctx.font = '500 14px ' + SANS;
    wrapText(ctx, d.desc || '', 92, 636, W - 184, 22, 2);

    // 评分 TOP
    ctx.fillStyle = 'rgba(246,240,228,.42)';
    ctx.font = '600 13px ' + SANS;
    ctx.letterSpacing = '3px';
    ctx.fillText('SCORE · 评分靠前号码', 92, 700);
    ctx.letterSpacing = '0px';

    var sy = 754, sr = 25;
    for (var k = 0; k < d.topF.length; k++) ball(ctx, 94 + sr + k * 62, sy, sr, d.topF[k], 'f');
    ctx.fillStyle = 'rgba(246,240,228,.25)';
    ctx.font = '300 28px ' + SANS;
    ctx.fillText('|', 506, sy + 10);
    for (var m = 0; m < d.topB.length; m++) ball(ctx, 560 + sr + m * 62, sy, sr, d.topB[m], 'b');

    // 回测数据
    var bt = d.backtest;
    var cw = 288, cgap = 24, cy = 838, ch = 126;
    statCard(ctx, 92, cy, cw, ch, '回测中奖率', bt ? (bt.winRate * 100).toFixed(1) + '%' : '未回测', bt ? '近 ' + bt.periods + ' 期 · ' + bt.trials + ' 注/期' : '点击「历史回测」生成');
    statCard(ctx, 92 + cw + cgap, cy, cw, ch, '纯随机基准', bt ? (bt.baseline * 100).toFixed(1) + '%' : '—', bt ? '同注数随机对照' : '点击「历史回测」生成');
    statCard(ctx, 92 + (cw + cgap) * 2, cy, cw, ch, '平均固定奖', bt ? bt.avgPrize.toFixed(1) + ' 元' : '—', bt ? '每注期望（仅固定奖）' : '不含浮动奖');

    // 其他两注
    ctx.fillStyle = 'rgba(246,240,228,.42)';
    ctx.font = '600 13px ' + SANS;
    ctx.letterSpacing = '3px';
    ctx.fillText('OTHER TICKETS · 另外两注', 92, 1032);
    ctx.letterSpacing = '0px';

    var oy = 1090, or = 19;
    (d.tickets || []).slice(1, 3).forEach(function (t, idx) {
      var rowY = oy + idx * 58;
      ctx.fillStyle = 'rgba(246,240,228,.35)';
      ctx.font = '600 13px ' + MONO;
      ctx.fillText('0' + (idx + 2), 92, rowY + 7);
      for (var p = 0; p < t.f.length; p++) ball(ctx, 150 + or + p * 48, rowY, or, t.f[p], 'f');
      ctx.fillStyle = 'rgba(246,240,228,.25)';
      ctx.font = '300 22px ' + SANS;
      ctx.fillText('+', 420, rowY + 6);
      for (var q = 0; q < t.b.length; q++) ball(ctx, 456 + or + q * 48, rowY, or, t.b[q], 'b');
    });

    // 底部
    ctx.strokeStyle = 'rgba(255,255,255,.10)';
    ctx.beginPath();
    ctx.moveTo(92, 1216.5);
    ctx.lineTo(W - 92, 1216.5);
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(246,240,228,.45)';
    ctx.font = '500 15px ' + SANS;
    ctx.fillText('历史数据不构成预测 · 开奖为独立随机事件 · 请理性购彩', 92, 1256);

    ctx.fillStyle = 'rgba(211,167,101,.8)';
    ctx.font = '600 14px ' + MONO;
    ctx.fillText('github.com/HA0329/DaLeTou-Analysis', 92, 1286);

    var time = new Date(d.generatedAt || Date.now());
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(246,240,228,.32)';
    ctx.font = '500 13px ' + MONO;
    ctx.fillText('生成于 ' + time.getFullYear() + '-' + pad2(time.getMonth() + 1) + '-' + pad2(time.getDate()) + ' ' +
      pad2(time.getHours()) + ':' + pad2(time.getMinutes()), W - 92, 1286);
    ctx.textAlign = 'left';
  }

  root.DltShare = { render: draw, WIDTH: W, HEIGHT: H };
})(typeof window !== 'undefined' ? window : this);
