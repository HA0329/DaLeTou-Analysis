/*
 * 插件：号码频率分析（frequency-analysis）
 * 负责频率、遗漏、和值、跨度、结构、重号邻号、012 路与后区专项面板。
 */
(function (root) {
  'use strict';
  root.DaLeTouPluginDefs = root.DaLeTouPluginDefs || [];
  root.DaLeTouPluginDefs.push({
    id: 'frequency-analysis',
    name: '号码频率分析',
    category: 'analysis',
    version: '1.0.0',
    description: '频次、遗漏、和值、跨度、结构、重号邻号、012 路与后区统计',
    permissions: ['data.read', 'ui.render'],
    services: ['renderers'],
    surfaces: ['freq', 'omit', 'sum', 'span', 'dist', 'repeat', 'mod3', 'backzone'],
    render: function (ctx) { ctx.services.renderers.renderFrequency(); },
    bind: function (ctx) { return ctx.services.renderers.bindFrequency(ctx); }
  });
})(typeof window !== 'undefined' ? window : this);