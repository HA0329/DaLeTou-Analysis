/*
 * 插件：随机性实验室（randomness-lab）
 * 负责「长期购彩模拟」与「分段卡方数据体检」：前者按真实奖级分布做蒙特卡洛，
 * 后者把历史按期切块做均匀性检验并给出热号错觉对照。计算全部复用 game-core.js 纯函数。
 */
(function (root) {
  'use strict';
  root.DaLeTouPluginDefs = root.DaLeTouPluginDefs || [];
  root.DaLeTouPluginDefs.push({
    id: 'randomness-lab',
    name: '随机性实验室',
    category: 'experiment',
    version: '1.0.0',
    description: '长期购彩模拟（按真实奖级精确分布的蒙特卡洛）与 500 期分段卡方数据体检',
    permissions: ['data.read', 'experiment.run', 'ui.render'],
    services: ['renderers'],
    surfaces: ['randomlab'],
    render: function (ctx) { ctx.services.renderers.renderRandomnessLab(); },
    bind: function (ctx) { return ctx.services.renderers.bindRandomnessLab(ctx); }
  });
})(typeof window !== 'undefined' ? window : this);