/*
 * 插件：玩法选号工具（pick-lab-tool）
 * 负责玩法实验室（复式 / 胆拖 / 预算反推 / 随机组合）与经典快捷选号。
 * 依赖「号码频率分析」插件提供遗漏数据。初始化在 setup 阶段完成一次。
 */
(function (root) {
  'use strict';
  root.DaLeTouPluginDefs = root.DaLeTouPluginDefs || [];
  root.DaLeTouPluginDefs.push({
    id: 'pick-lab-tool',
    name: '玩法选号工具',
    category: 'tool',
    version: '1.0.0',
    description: '复式、胆拖、预算核算、随机组合与选号对照最新一期',
    permissions: ['data.read', 'ui.render'],
    requires: { 'frequency-analysis': '^1.0.0' },
    services: ['renderers'],
    surfaces: ['pick'],
    setup: function (ctx) { ctx.services.renderers.setupPick(ctx); },
    bind: function (ctx) { return ctx.services.renderers.bindPick(ctx); }
  });
})(typeof window !== 'undefined' ? window : this);