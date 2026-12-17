/*
 * SsqCheck — 双色球中奖查询（薄包装）
 *
 * 实现全部在 js/game-check.js，由 js/ssq-shared.js 的双色球规则生成；
 * 本文件只负责绑定并暴露 window.SsqCheck / global.SsqCheck。
 */
(function (root) {
  'use strict';
  var GameCheck = root.GameCheck || (typeof require === 'function' ? require('./game-check.js') : null);
  root.SsqCheck = GameCheck.create(root.SsqShared);
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
