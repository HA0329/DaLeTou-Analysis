/*
 * DltShared — 大乐透基础工具（薄包装）
 *
 * 实现全部在 js/game-shared.js，由 js/game-rules.js 的大乐透规则生成；
 * 本文件只负责把大乐透规则绑定到通用工厂上，保持 window.DltShared / require('../js/dlt-shared.js') 的旧接口。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./game-rules.js'), require('./game-shared.js'));
  } else {
    root.DltShared = factory(root.GameRules, root.GameShared);
  }
})(typeof self !== 'undefined' ? self : this, function (GameRules, GameShared) {
  'use strict';
  return GameShared.create(GameRules.DLT);
});
