/*
 * 插件：中奖查询（number-check）
 * 负责中奖查询面板的事件初始化；判定逻辑复用 game-check.js 纯计算模块。
 */
(function (root) {
  'use strict';
  root.DaLeTouPluginDefs = root.DaLeTouPluginDefs || [];
  root.DaLeTouPluginDefs.push({
    id: 'number-check',
    name: '中奖查询',
    category: 'tool',
    version: '1.0.0',
    description: '按历史开奖逐注核对中奖条件与固定奖金额',
    permissions: ['data.read', 'ui.render'],
    services: ['renderers'],
    surfaces: ['check'],
    setup: function (ctx) { ctx.services.renderers.setupCheck(ctx); }
  });
})(typeof window !== 'undefined' ? window : this);