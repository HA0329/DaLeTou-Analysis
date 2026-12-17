/*
 * DltShare — 大乐透预测分享图（薄包装）
 *
 * 绘制实现在 js/game-share.js，版式参数来自 js/game-rules.js 的大乐透 share 配置；
 * 本文件只负责绑定并暴露 window.DltShare。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./game-rules.js'), require('./game-share.js'));
  } else {
    root.DltShare = factory(root.GameRules, root.GameShare);
  }
})(typeof self !== 'undefined' ? self : this, function (GameRules, GameShare) {
  'use strict';
  return GameShare.create(GameRules.DLT);
});
