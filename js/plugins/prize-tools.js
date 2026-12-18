/*
 * 插件：奖金与组合工具（prize-tools）
 * 负责组合统计与奖金 / 返奖率面板。
 */
(function (root) {
  'use strict';
  root.DaLeTouPluginDefs = root.DaLeTouPluginDefs || [];
  root.DaLeTouPluginDefs.push({
    id: 'prize-tools',
    name: '奖金与组合工具',
    category: 'analysis',
    version: '1.0.0',
    description: '组合统计、奖级结构与返奖率分析',
    permissions: ['data.read', 'ui.render'],
    services: ['renderers'],
    surfaces: ['combo', 'prize'],
    render: function (ctx) { ctx.services.renderers.renderPrize(); },
    bind: function () { /* 纯展示面板，无独立交互 */ }
  });
})(typeof window !== 'undefined' ? window : this);