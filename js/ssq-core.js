/*
 * SsqCore — 双色球统计 / 预测 / 回测引擎（薄包装）
 *
 * 实现全部在 js/game-core.js，由 js/ssq-shared.js 的双色球规则生成；
 * 本文件只负责绑定双色球 Shared，保持 window.SsqCore / require('../js/ssq-core.js') 的旧接口。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./ssq-shared.js'), require('./game-core.js'));
  } else {
    root.SsqCore = factory(root.SsqShared, root.GameCore);
  }
})(typeof self !== 'undefined' ? self : this, function (Shared, GameCore) {
  'use strict';
  return GameCore.create(Shared);
});
