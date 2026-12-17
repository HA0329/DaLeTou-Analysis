/*
 * SsqShared — 双色球基础工具（薄包装）
 *
 * 实现全部在 js/game-shared.js，由 js/game-rules.js 的双色球规则生成；
 * 本文件只负责把双色球规则绑定到通用工厂上，保持 window.SsqShared / require('../js/ssq-shared.js') 的旧接口。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./game-rules.js'), require('./game-shared.js'));
  } else {
    root.SsqShared = factory(root.GameRules, root.GameShared);
  }
})(typeof self !== 'undefined' ? self : this, function (GameRules, GameShared) {
  'use strict';
  return GameShared.create(GameRules.SSQ);
});
