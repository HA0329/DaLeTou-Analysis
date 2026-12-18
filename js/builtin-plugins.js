/*
 * BuiltInPlugins —— 内置插件入口。
 *
 * 两种消费方式：
 *   1. definitions()：返回 js/plugins/*.js 静态声明的完整插件定义（含 surfaces / services /
 *      setup / bind / render），由 PluginHost 调度，是页面实际运行路径。
 *   2. register(registry)：仅登记元信息清单（阶段 5 的轻量模式），供独立使用 / 兼容测试。
 *
 * 边界：只允许同源静态脚本声明的内置插件；不执行第三方在线 JavaScript。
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

  // 阶段 6：完整插件定义（js/plugins/*.js 静态注册到全局队列）
  function definitions() {
    var g = (typeof globalThis !== 'undefined') ? globalThis : (typeof window !== 'undefined' ? window : null);
    var list = g && Array.isArray(g.DaLeTouPluginDefs) ? g.DaLeTouPluginDefs : [];
    return list.slice();
  }

  // 阶段 5 兼容入口：只注册元信息并激活（无 render / bind）
  function register(registry, env) {
    if (!registry || typeof registry.register !== 'function') throw new Error('缺少 FeatureRegistry 实例');
    builtInDefs(env).forEach(function (def) { registry.register(def); });
    registry.activateAll();
    return registry.snapshot();
  }

  return { register: register, builtInDefs: builtInDefs, definitions: definitions };
});