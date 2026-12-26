/*
 * SsqApp — 双色球页面配置入口：将双色球的差异配置交给通用页面引擎 js/game-app.js
 *
 * 依赖（按 defer 顺序加载）：ssq-data.js → game-rules → game-shared → ssq-shared → ssq-sources
 *   → game-core → ssq-core → dlt-charts → pick-lab-core → pick-lab
 *   → game-check → ssq-check → game-share → ssq-share → game-app → ssq-app
 */
(function (root) {
  'use strict';

  if (!root.GameApp || !root.SsqShared) return;

  root.GameApp.create({
    logTag: 'SSQ',
    Shared: root.SsqShared,
    Core: root.SsqCore,
    Charts: root.DltCharts,
    Check: root.SsqCheck,
    Share: root.SsqShare,
    Sources: root.SsqSources,
    updateCmd: 'node update-ssq.js',
    keys: { cache: 'ssq_analysis_cache_v1', range: 'ssq_range_v1', theme: 'ssq_theme_v1', collapse: 'ssq_collapsed_v1' },
    onlineName: '在线实时',
    saleCutoff: '20:00',
    saveLabel: '写入数据',
    shortOnlineRe: /福彩|官网/,
    shortOnlineHit: '福彩官网',
    shortOnlineMiss: '新浪彩票',
    staleHint: '点击顶部「同步最新」即可获取仓库里的最新数据。',
    csvPrefix: '双色球历史开奖_',
    btFootnote: '平均奖金按双色球常规 6 个固定奖估算（福运奖未计入），一/二等奖浮动不计。',
    matrixHeadNum: false,
    autoCheckLatestGuard: false,
    backzoneIds: null,
    hints: {
      file: '本地文件模式：优先请求新浪彩票公开接口，失败时读取同目录 ssq-data.js；只写入浏览器缓存，不修改本地文件',
      local: '经本地服务器代理，按「中国福彩官网 → 新浪彩票」顺序增量拉取最新开奖；失败时改用仓库 ssq-data.js',
      remote: '直连新浪彩票公开接口增量拉取最新开奖；失败时改用仓库已同步数据'
    },
    netErrorLocalFile: '无法连接新浪彩票，且本地 ssq-data.js 也没有更新。请联网后重试；当前仍按已有数据显示',
    netErrorLocalServer: '无法连接福彩官网 / 新浪彩票，请检查本地服务器（/ssq-api）与网络后重试；当前仍按已有数据显示',
    healthTitle: '中国福彩官网 / 新浪彩票',
    actionsText: '周二 / 周四 / 周日 21:45 起（23:00、23:30 兜底）',
    repoFallbackNote: '在线源不可用时读取 ssq-data.js',
    net: {
      fileStrategy: 'online-first',
      emptySetsOnline: true,
      allowRepoFallback: function (isLocal, loc) { return !isLocal || loc.protocol === 'file:'; },
      latestKey: 'ssq',
      maxNewPages: 4,
      savePayload: 'wrapped',
      sourceNames: { cwl: '福彩官网', sina: '新浪彩票' },
      endpoints: function (isLocal, loc) {
        var CWL_BASE = (isLocal && loc.protocol !== 'file:') ? loc.origin + '/ssq-api' : null;
        return {
          updateArgs: { sources: CWL_BASE ? ['cwl', 'sina'] : ['sina'], cwlBase: CWL_BASE },
          healthArgs: { cwlBase: CWL_BASE, jsonp: true, timeout: 10000 },
          saveUrl: (isLocal && loc.protocol !== 'file:') ? loc.origin + '/save-ssq-data' : null
        };
      }
    }
  });
})(typeof window !== 'undefined' ? window : this);
//（注：内容由AI生成）