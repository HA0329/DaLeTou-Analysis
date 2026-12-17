/*
 * SsqShare — 双色球预测分享图（薄包装）
 *
 * 绘制实现在 js/game-share.js，版式参数来自 js/game-rules.js 的双色球 share 配置；
 * 本文件只负责绑定并暴露 window.SsqShare。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./game-rules.js'), require('./game-share.js'));
  } else {
    root.SsqShare = factory(root.GameRules, root.GameShare);
  }
})(typeof self !== 'undefined' ? self : this, function (GameRules, GameShare) {
  'use strict';
  return GameShare.create(GameRules.SSQ);
});
