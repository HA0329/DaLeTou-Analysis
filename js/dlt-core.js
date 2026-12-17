/*
 * DltCore — 大乐透统计 / 预测 / 回测引擎（薄包装）
 *
 * 实现全部在 js/game-core.js，由 js/dlt-shared.js 的大乐透规则生成；
 * 本文件只负责绑定大乐透 Shared，保持 window.DltCore / require('../js/dlt-core.js') 的旧接口。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./dlt-shared.js'), require('./game-core.js'));
  } else {
    root.DltCore = factory(root.DltShared, root.GameCore);
  }
})(typeof self !== 'undefined' ? self : this, function (Shared, GameCore) {
  'use strict';
  return GameCore.create(Shared);
});
