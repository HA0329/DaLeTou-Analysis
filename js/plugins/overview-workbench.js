/*
 * 插件：研究工作台（overview-workbench）
 * 负责首次进入时的概览卡片、工作台摘要、最新一期与奖池走势。
 * 渲染与事件实现由宿主服务 renderers 提供，本文件只声明能力边界。
 */
(function (root) {
  'use strict';
  root.DaLeTouPluginDefs = root.DaLeTouPluginDefs || [];
  root.DaLeTouPluginDefs.push({
    id: 'overview-workbench',
    name: '研究工作台',
    category: 'analysis',
    version: '1.0.0',
    description: '工作台摘要、概览卡片、最新开奖与奖池走势',
    permissions: ['data.read', 'ui.render'],
    services: ['renderers'],
    surfaces: ['overview', 'latest', 'pooltrend', 'wbSummary'],
    render: function (ctx) { ctx.services.renderers.renderOverview(); },
    bind: function (ctx) { return ctx.services.renderers.bindOverview(ctx); }
  });
})(typeof window !== 'undefined' ? window : this);