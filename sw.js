/*
 * Service Worker —— 离线可用（网络优先，失败时回退缓存）
 *
 * 策略说明：本项目的核心数据 data.js / ssq-data.js 会随开奖持续更新，因此所有请求都走
 * 「网络优先」：联网时永远拿最新版本，断网 / 官网不可用时用缓存兜底。
 * 不使用 cache-first，避免用户看到过期数据。
 */
const CACHE = 'dlt-cache-v3.2.0';
const ASSETS = [
  './',
  './大乐透历史数据分析.html',
  './双色球历史数据分析.html',
  './css/styles.css',
  './js/game-rules.js',
  './js/game-shared.js',
  './js/game-core.js',
  './js/game-check.js',
  './js/game-share.js',
  './js/game-app.js',
  './js/dlt-shared.js',
  './js/dlt-sources.js',
  './js/dlt-core.js',
  './js/dlt-charts.js',
  './js/feature-registry.js',
  './js/plugin-host.js',
  './js/builtin-plugins.js',
  './js/plugins/overview-workbench.js',
  './js/plugins/frequency-analysis.js',
  './js/plugins/visualization-core.js',
  './js/plugins/prize-tools.js',
  './js/plugins/experiment-lab.js',
  './js/plugins/history-records.js',
  './js/plugins/pick-lab-tool.js',
  './js/plugins/number-check.js',
  './js/plugins/randomness-lab.js',
  './js/pick-lab-core.js',
  './js/pick-lab.js',
  './js/dlt-check.js',
  './js/dlt-share.js',
  './js/dlt-app.js',
  './js/ssq-shared.js',
  './js/ssq-sources.js',
  './js/ssq-core.js',
  './js/ssq-check.js',
  './js/ssq-share.js',
  './js/ssq-app.js',
  './assets/logo.svg',
  './assets/favicon.svg',
  './data.js',
  './ssq-data.js',
  './manifest.webmanifest',
  './manifest-ssq.webmanifest'
];

self.addEventListener('install', (ev) => {
  ev.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.all(ASSETS.map((u) => c.add(new Request(u, { cache: 'reload' })).catch(() => null))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (ev) => {
  ev.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (ev) => {
  const req = ev.request;
  if (req.method !== 'GET') return;                       // /save-data 等写操作不拦截
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;        // 官网代理等跨域请求不拦截
  if (/^\/(dlt-api|save-data|ssq-api|save-ssq-data)(\/|$)/.test(url.pathname)) return;

  ev.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          // 缓存键去掉查询参数（?v=… 等）：同一资源只保留一份副本，
          // 避免每次发版都按新的 ?v= 再存一份，断网时也能用 ignoreSearch 命中。
          const key = new Request(url.origin + url.pathname);
          caches.open(CACHE).then((c) => c.put(key, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => {
        if (hit) return hit;
        let pathname = url.pathname;
        try { pathname = decodeURIComponent(pathname); } catch (e) { /* 保持原路径 */ }
        const fallback = pathname.indexOf('双色球') >= 0
          ? './双色球历史数据分析.html'
          : './大乐透历史数据分析.html';
        return caches.match(fallback);
      }))
  );
});
