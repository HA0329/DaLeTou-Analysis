/*
 * DltCheck — 大乐透中奖查询（薄包装）
 *
 * 实现全部在 js/game-check.js，由 js/dlt-shared.js 的大乐透规则生成；
 * 本文件只负责绑定并暴露 window.DltCheck / global.DltCheck。
 */
(function (root) {
  'use strict';
  var GameCheck = root.GameCheck || (typeof require === 'function' ? require('./game-check.js') : null);
  root.DltCheck = GameCheck.create(root.DltShared);
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
