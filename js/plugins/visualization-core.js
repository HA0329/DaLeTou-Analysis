/*
 * 插件：Canvas 图表引擎（visualization-core）
 * 负责走势图、号码矩阵、共现热力图等 Canvas 面板及其交互。
 */
(function (root) {
  'use strict';
  root.DaLeTouPluginDefs = root.DaLeTouPluginDefs || [];
  root.DaLeTouPluginDefs.push({
    id: 'visualization-core',
    name: 'Canvas 图表引擎',
    category: 'visualization',
    version: '1.0.0',
    description: '走势图、号码矩阵、共现热力图与表格渲染',
    permissions: ['data.read', 'ui.render'],
    services: ['renderers'],
    surfaces: ['trend', 'matrix', 'cooccur'],
    render: function (ctx) { ctx.services.renderers.renderVisualization(); },
    bind: function (ctx) { return ctx.services.renderers.bindVisualization(ctx); }
  });
})(typeof window !== 'undefined' ? window : this);