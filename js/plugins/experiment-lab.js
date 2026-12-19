/*
 * 插件：策略实验实验室（experiment-lab）
 * 负责预测评分、历史回测与训练段 / 保留段多种子实验报告。
 * 依赖「号码频率分析」插件，权限额外声明 experiment.run。
 */
(function (root) {
  'use strict';
  root.DaLeTouPluginDefs = root.DaLeTouPluginDefs || [];
  root.DaLeTouPluginDefs.push({
    id: 'experiment-lab',
    name: '策略实验实验室',
    category: 'experiment',
    version: '1.0.0',
    description: '预测评分、历史回测、训练段 / 保留段多种子随机对照与置信区间报告',
    permissions: ['data.read', 'experiment.run', 'ui.render'],
    requires: { 'frequency-analysis': '^1.0.0' },
    services: ['renderers'],
    surfaces: ['predict'],
    render: function (ctx) { ctx.services.renderers.renderPrediction(); },
    bind: function (ctx) { return ctx.services.renderers.bindPrediction(ctx); }
  });
})(typeof window !== 'undefined' ? window : this);