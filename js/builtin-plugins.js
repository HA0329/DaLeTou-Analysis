/*
 * BuiltInPlugins —— 阶段 5：把既有页面能力登记为受控内置插件。
 *
 * 说明：本轮先完成插件清单、依赖、权限与生命周期登记；现有面板渲染仍由主应用保留。
 * 后续迁移时，可把对应计算 / 渲染逻辑逐步移入各插件上下文，而不必重写整个主应用。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BuiltInPlugins = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function builtInDefs(env) {
    env = env || {};
    return [
      {
        id: 'history-records',
        name: '历史记录',
        category: 'tool',
        version: '1.0.0',
        description: '开奖记录、期号搜索、分页与记录回填',
        permissions: ['data.read', 'ui.render'],
        routes: ['#records']
      },
      {
        id: 'frequency-analysis',
        name: '号码频率分析',
        category: 'analysis',
        version: '1.0.0',
        description: '频次、遗漏、分布与历史样本研究',
        permissions: ['data.read', 'ui.render'],
        routes: ['#freq', '#omit']
      },
      {
        id: 'visualization-core',
        name: 'Canvas 图表引擎',
        category: 'visualization',
        version: '1.0.0',
        description: '走势图、热力图、号码矩阵与表格渲染',
        permissions: ['ui.render'],
        routes: ['#trend', '#matrix', '#cooccur']
      },
      {
        id: 'experiment-lab',
        name: '策略实验实验室',
        category: 'experiment',
        version: '1.0.0',
        description: '训练段 / 保留段、多种子随机对照、置信区间与校正 p 值报告',
        permissions: ['data.read', 'experiment.run', 'ui.render'],
        requires: { 'frequency-analysis': '^1.0.0' },
        routes: ['#predict'],
        lifecycle: {
          activate: function (payload, ctx) {
            ctx.emit('mounted', { game: payload.game || env.game || '' });
          }
        }
      },
      {
        id: 'pick-lab-tool',
        name: '玩法选号工具',
        category: 'tool',
        version: '1.0.0',
        description: '复式、胆拖、预算核算与随机组合工具',
        permissions: ['data.read', 'ui.render'],
        routes: ['#pick']
      }
    ];
  }

  function register(registry, env) {
    if (!registry || typeof registry.register !== 'function') throw new Error('缺少 FeatureRegistry 实例');
    builtInDefs(env).forEach(function (def) { registry.register(def); });
    registry.activateAll();
    return registry.snapshot();
  }

  return { register: register, builtInDefs: builtInDefs };
});
