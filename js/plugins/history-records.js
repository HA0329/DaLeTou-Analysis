/*
 * 插件：历史记录（history-records）
 * 负责开奖记录表、期号搜索、分页、公告展开与 CSV 导出。
 */
(function (root) {
  'use strict';
  root.DaLeTouPluginDefs = root.DaLeTouPluginDefs || [];
  root.DaLeTouPluginDefs.push({
    id: 'history-records',
    name: '历史记录',
    category: 'tool',
    version: '1.0.0',
    description: '开奖记录、期号搜索、分页、公告展开与 CSV 导出',
    permissions: ['data.read', 'ui.render'],
    services: ['renderers'],
    surfaces: ['records'],
    render: function (ctx) { ctx.services.renderers.renderRecords(); },
    bind: function (ctx) { return ctx.services.renderers.bindRecords(ctx); }
  });
})(typeof window !== 'undefined' ? window : this);