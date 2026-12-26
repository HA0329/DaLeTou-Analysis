/*
 * DltApp — 大乐透页面配置入口：将大乐透的差异配置交给通用页面引擎 js/game-app.js
 *
 * 依赖（按 defer 顺序加载）：data.js → game-rules → game-shared → dlt-shared → dlt-sources
 *   → game-core → dlt-core → dlt-charts → pick-lab-core → pick-lab
 *   → game-check → dlt-check → game-share → dlt-share → game-app → dlt-app
 */
(function (root) {
  'use strict';

  if (!root.GameApp || !root.DltShared) return;

  root.GameApp.create({
    logTag: 'DLT',
    Shared: root.DltShared,
    Core: root.DltCore,
    Charts: root.DltCharts,
    Check: root.DltCheck,
    Share: root.DltShare,
    Sources: root.DltSources,
    updateCmd: 'node update.js',
    keys: { cache: 'dlt_analysis_cache_v3', range: 'dlt_range_v1', theme: 'dlt_theme_v1', collapse: 'dlt_collapsed_v1' },
    onlineName: '官网实时',
    saleCutoff: '21:00',
    saveLabel: '写入数据文件',
    shortOnlineRe: /中彩/,
    shortOnlineHit: '中彩网',
    shortOnlineMiss: '官网实时',
    staleHint: '点击顶部「🔄 在线更新」即可同步最新数据。',
    csvPrefix: '大乐透历史开奖_',
    btFootnote: '平均奖金按 2026 新规固定奖基本档估算，一/二等奖浮动不计。',
    matrixHeadNum: true,
    autoCheckLatestGuard: true,
    // 后区专项面板仅大乐透页面提供
    backzoneIds: {
      pairs: 'backPairs',
      stats: 'backStats',
      sumHist: 'chartBackSumHist',
      spanHist: 'chartBackSpanHist',
      sumTrend: 'chartBackSumTrend',
      freq2: 'chartBackFreq2'
    },
    hints: {
      file: '本地文件模式：只读检查云端最新数据，点击后写入浏览器缓存，不修改本地 data.js',
      local: '经本地服务器代理，按「体彩官网 → 中彩网」顺序自动降级增量拉取最新开奖',
      remote: '按「体彩官网 → 中彩网」顺序自动降级增量拉取；失败时改用仓库已同步数据'
    },
    netErrorLocalFile: '浏览器禁止 file:// 页面跨域请求。请通过「启动页面.bat」打开本页（本地服务器模式）后再点在线更新',
    netErrorLocalServer: '无法连接体彩官网 / 中彩网，请检查网络或本地服务器（/dlt-api 代理）后重试；当前仍按已有数据显示',
    healthTitle: '体彩官网 / 中彩网',
    actionsText: '每周一 / 三 / 六 21:45、23:00、23:30 自动同步',
    net: {
      fileStrategy: 'remote',
      emptySetsOnline: false,
      allowRepoFallback: function (isLocal) { return !isLocal; },
      latestKey: 'dlt',
      maxNewPages: 6,
      savePayload: 'rows',
      sourceNames: { sporttery: '体彩官网', zhcw: '中彩网' },
      endpoints: function (isLocal, loc) {
        var REAL_API = (root.DltSources && root.DltSources.SPORTTERY_API) ||
          'https://webapi.sporttery.cn/gateway/lottery/getHistoryPageListV1.qry';
        var API_BASE = isLocal
          ? (loc.protocol === 'file:' ? 'http://127.0.0.1:8123' : loc.origin) + '/dlt-api'
          : REAL_API;
        return {
          updateArgs: { sources: ['sporttery', 'zhcw'], sportteryBase: API_BASE },
          healthArgs: { sportteryBase: API_BASE, jsonp: true, timeout: 10000 },
          saveUrl: isLocal ? (loc.protocol === 'file:' ? 'http://127.0.0.1:8123' : loc.origin) + '/save-data' : null
        };
      }
    }
  });
})(typeof window !== 'undefined' ? window : this);
//（注：内容由AI生成）