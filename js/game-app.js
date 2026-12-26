/*
 * GameApp — 双彩种通用页面渲染与交互（数据源管理 / 全局统计范围 / 各面板渲染 / 在线更新）
 *
 * 大乐透与双色球共用这一套渲染与交互实现；游戏差异由 js/game-rules.js 的规则
 * 和 dlt-app.js / ssq-app.js 传入的配置决定（数据文件、接口地址、页面文案等）。
 *
 * 依赖（按 defer 顺序加载）：数据文件 → game-rules → game-shared → {game}-shared
 *   → {game}-sources → game-core → {game}-core → dlt-charts → pick-lab-core → pick-lab
 *   → game-check → {game}-check → game-share → {game}-share → game-app → {game}-app
 */
(function (root) {
  'use strict';

  root.GameApp = {
    create: function (cfg) {
      var Shared = cfg.Shared, Core = cfg.Core, Charts = cfg.Charts;
      var Check = cfg.Check, Share = cfg.Share, Sources = cfg.Sources;
      var GAME = Shared.GAME;
      var $ = function (id) { return document.getElementById(id); };
      var esc = Shared.esc, pad2 = Shared.pad2;
      var FRONT_MAX = Shared.FRONT_MAX, BACK_MAX = Shared.BACK_MAX;
      var FRONT_PICK = GAME.front.pick, BACK_PICK = GAME.back.pick;
      var BIG_START = Math.floor(FRONT_MAX / 2) + 1;
      var ZONE1_END = Math.ceil(FRONT_MAX / 3), ZONE2_END = ZONE1_END * 2;
      var FL = GAME.front.label, BL = GAME.back.label;
      var EIGHT_YI = Shared.EIGHT_YI;
      var HAS_UPGRADE = !!GAME.upgradePool;
      var DF = GAME.dataFile;
      var D = { rowsVar: DF.rowsVar, metaVar: DF.metaVar, name: DF.name };
      var DRAW_TIME = pad2(GAME.draw.hour) + ':' + pad2(GAME.draw.minute);
      var SALE_CUTOFF = cfg.saleCutoff || '21:00';
      var NET = cfg.net || {};
      var KEYS = cfg.keys;
      var CACHE_KEY = KEYS.cache, RANGE_KEY = KEYS.range, THEME_KEY = KEYS.theme, COLLAPSE_KEY = KEYS.collapse;
      var PAGE_SIZE = 100;
      var BZ = cfg.backzoneIds || null;
      var DRAWS_PER_YEAR = GAME.draw.weekdays.length * 52;   // 3 期 / 周 × 52 周 = 156 期 / 年

      if (!window[D.rowsVar] || !window[D.rowsVar].length) {
        showLoadError();
        return;
      }

      // 数据文件没加载到（网络抖动 / 文件缺失）时给一句人话 + 一个「重新加载」按钮，而不是让人去敲命令行
      function showLoadError() {
        var html = '<div class="load-error" role="alert">' +
          '<div class="load-error-title">⚠️ 数据文件没能加载</div>' +
          '<p class="load-error-msg">页面需要同目录的 <b>' + esc(D.name) + '</b> 才能显示统计。多半是网络闪断，或者 ' + esc(D.name) + ' 与页面不在同一个文件夹。</p>' +
          '<button type="button" class="btn btn-primary" id="btnLoadRetry">重新加载数据</button>' +
          '<p class="load-error-sub">点一次试试；仍不行就刷新页面，或确认同目录下存在 ' + esc(D.name) + '。</p>' +
          '</div>';
        document.body.insertAdjacentHTML('afterbegin', html);
        var btn = document.getElementById('btnLoadRetry');
        if (!btn) return;
        btn.addEventListener('click', function () {
          btn.disabled = true;
          btn.textContent = '正在重新加载…';
          var script = document.createElement('script');
          script.src = D.name + '?t=' + Date.now();
          script.onload = function () {
            if (window[D.rowsVar] && window[D.rowsVar].length) {
              if (location && typeof location.reload === 'function') location.reload();
              return;
            }
            btn.disabled = false;
            btn.textContent = '重新加载数据';
            var sub = document.querySelector('.load-error-sub');
            if (sub) sub.textContent = '仍然没拿到数据：请检查网络后刷新页面。';
          };
          script.onerror = function () {
            btn.disabled = false;
            btn.textContent = '重新加载数据';
            var sub = document.querySelector('.load-error-sub');
            if (sub) sub.textContent = '仍然没拿到数据：请检查网络后刷新页面。';
          };
          document.head.appendChild(script);
        });
      }

  // ---------- 状态 ----------
  var state = { rows: [], meta: {}, range: 0 };
  // 页面加载时 data.js 的内置数据快照。
  // 必须在此处固定：loadLatestDataJs() 会重写 window[D.rowsVar]，
  // 若「恢复内置」直接读 window[D.rowsVar]，一旦那次加载拿到的是较旧版本，
  // 用户点「恢复内置」就会把数据倒退回去（缓存更新、内置反而更旧）。
  var INITIAL_RAW = window[D.rowsVar];
  var S = null;        // 当前统计范围下的统计量
  var SAll = null;     // 全量统计量（用于记录表 / 总量卡片）
  var rangeRows = null; // 当前统计范围对应的数据切片（新→旧），频率提示等直接消费
  var labTab = 'sim';        // 随机性实验室当前页签：sim 长期模拟 / audit 数据体检
  var labSimPeriods = 1560;  // 长期模拟的连买期数（默认 10 年）
  var expMonthly = 20;       // 规则页期望账：每月预算（元）
  var expYears = 10;         // 规则页期望账：坚持年数
  var btnBusy = false;
  // 自动检查已抓到的数据：点击提示时直接应用，避免二次请求导致「点了没反应」
  var pendingUpdate = null;
  // file:// 模式下的云端版本提醒：只记住期号，点击时再拉完整数据（不写本地文件）
  var remotePending = null;
  var selNum = null;   // 当前选中的号码 {zone, num}
  var lastPicks = null;
  var classicPicks = null; // 经典快捷玩法的最近结果；实验室结果失效时恢复，避免可见号码却无法复制
  var pickLab = null;
  var predMethod = 'ensemble';
  var predScores = null;
  var lastBacktest = null;    // 最近一次回测结果（供预测面板引用「该方法的回测表现」）
  var lastExperiment = null;  // 最近一次策略实验报告（训练段 / 保留段 / 多种子对照）
  var pluginHost = null;      // 阶段 6：插件宿主内核（调度 render / bind / 启停 / 权限）
  var pluginQuery = '';       // 插件中心搜索关键词（会话内有效）
  var pluginFilter = 'all';   // 插件中心状态筛选：all / active / disabled / error
  var PLUGIN_KEY = GAME.id + '_plugins_v1'; // 插件启停偏好（按彩种独立保存）
  var btSeed = 20260101;      // 当前回测种子（可「换一组种子」，换后结果仍可复现）
  var trendRange = 30;
  var trendShowOmit = false;
  var omitSort = { front: { key: 'num', asc: true }, back: { key: 'num', asc: true } };
  var countdownTimer = null;

  // ---------- 基础工具 ----------
  function ball(n, zone, sm, title) {
    return '<span class="ball ' + (zone === 'f' ? 'f' : 'b') + (sm ? ' sm' : '') + '"' +
      (title ? ' title="' + esc(title) + '"' : '') + '>' + pad2(n) + '</span>';
  }
  function balls(arr, zone, sm) { return arr.map(function (n) { return ball(n, zone, sm); }).join(''); }
  function fmtYi(n) { return Shared.fmtYi(n); }
  function fmtNum(n) { return Shared.fmtNum(n); }
  function fmtMoney(n) { return Shared.fmtMoney(n); }
  function pct(x, d) { return (x * 100).toFixed(d == null ? 2 : d) + '%'; }
  function pValueText(p) { return p < 0.0001 ? '<0.0001' : Number(p).toFixed(4); }

  function toast(msg, ok, action) {
    var t = $('toast');
    t.textContent = '';
    var span = document.createElement('span');
    span.textContent = msg;
    t.appendChild(span);
    if (action) {
      var b = document.createElement('button');
      b.textContent = action.label;
      b.className = 'toast-btn';
      b.addEventListener('click', function () {
        if (b.disabled) return;
        b.disabled = true;
        b.textContent = '处理中…';
        clearTimeout(toast._timer);
        t.className = 'toast show';
        if (!action.onClick) return;
        try {
          var ret = action.onClick();
          if (ret && typeof ret.then === 'function') {
            ret.catch(function () { /* 回调内部已给出错误提示 */ });
          }
        } catch (e) {
          t.className = 'toast';
          b.disabled = false;
          b.textContent = action.label;
          toast('❌ 操作失败：' + e.message, false);
        }
      });
      t.appendChild(b);
    }
    t.className = 'toast show' + (ok ? ' ok' : ok === false ? ' err' : '');
    clearTimeout(toast._timer);
    toast._timer = setTimeout(function () { t.className = 'toast'; }, action ? 20000 : 3400);
  }

  function fmtTime(ts) {
    if (!ts) return '';
    var d = new Date(ts);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  // 「数据更新于」角标：优先用数据文件 generatedAt，其次用本次拉取时间
  function dataUpdateLabel() {
    var m = state.meta || {};
    var raw = m.generatedAt || m.fetchedAt || (window[D.metaVar] && window[D.metaVar].generatedAt);
    if (!raw) return '—';
    var ts = typeof raw === 'number' ? raw : new Date(raw).getTime();
    return isNaN(ts) ? '—' : fmtTime(ts).slice(5);
  }
  function store(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* 忽略配额/隐私模式 */ } }
  function recall(key, fallback) {
    try { var v = JSON.parse(localStorage.getItem(key) || 'null'); return v == null ? fallback : v; }
    catch (e) { return fallback; }
  }

  // ---------- 主题 ----------
  var CHART_THEME = {
    light: {
      grid: '#e8edf4', axis: '#94a3b8', label: '#64748b', value: '#334155', highlight: '#0f172a', heatEmpty: '#f8fafc',
      heatPalette: ['#eef2f7', '#fbdcdc', '#f3b6b8', '#e88d86', '#d95a54', '#c8102e'],
      heatDiverging: ['#245a9b', '#6d94c9', '#c9d9ee', '#f4f6f9', '#f2b8b2', '#e88d86', '#c8102e']
    },
    dark: {
      grid: '#223149', axis: '#64748b', label: '#94a3b8', value: '#cbd5e1', highlight: '#f8fafc', heatEmpty: '#0f1a2b',
      heatPalette: ['#1a1f2a', '#3a1d1e', '#5c2528', '#8a2f30', '#b83c3c', '#ff5c55'],
      heatDiverging: ['#5b84cc', '#7aa2e8', '#243248', '#191c22', '#5c2528', '#b83c3c', '#ff5c55']
    }
  };
  function applyTheme(name) {
    document.documentElement.setAttribute('data-theme', name);
    var btn = $('btnTheme');
    if (btn) btn.textContent = name === 'dark' ? '☀' : '☾';
    Charts.setTheme(CHART_THEME[name] || CHART_THEME.light);
    store(THEME_KEY, name);
  }
  function initTheme() {
    var saved = recall(THEME_KEY, null);
    if (!saved) saved = (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
    applyTheme(saved);
  }

  // ---------- 数据源：缓存 / 内置 / 在线 ----------
  function readCache() {
    var c = recall(CACHE_KEY, null);
    if (c && Array.isArray(c.rows) && c.rows.length >= 100) return c;
    return null;
  }
  function writeCache(rows, fetchedAt) {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify({ fetchedAt: fetchedAt, rows: rows })); }
    catch (e) {
      // localStorage 上限（约 5MB）可能不够存 2900+ 期完整数据：缓存失败不影响本次使用，但要明确告知
      toast('⚠️ 本地存储空间不足，最新数据未能缓存（本次仍正常使用）。可点「恢复内置」清理旧缓存后重试', false);
    }
  }
  function clearCache() { try { localStorage.removeItem(CACHE_KEY); } catch (e) { /* 忽略 */ } }

  function pickInitialRows() {
    var cache = readCache();
    if (cache && cache.rows.length >= window[D.rowsVar].length) {
      var a = String((cache.rows[0] && cache.rows[0][0]) || '');
      var b = String((window[D.rowsVar][0] && window[D.rowsVar][0][0]) || '');
      if (a >= b) return { rows: cache.rows, meta: { source: 'cache', fetchedAt: cache.fetchedAt } };
    }
    var dm = window[D.metaVar] || {};
    if (dm.latest && dm.source) {
      var ts = dm.generatedAt ? Date.parse(dm.generatedAt) : NaN;
      return {
        rows: window[D.rowsVar],
        meta: { source: 'repo', sourceName: dm.sourceName || '仓库同步数据', fetchedAt: isNaN(ts) ? null : ts }
      };
    }
    return { rows: window[D.rowsVar], meta: { source: 'builtin', fetchedAt: null } };
  }

  // ---------- 在线数据 ----------
  // 各彩种的数据源适配在 js/{dlt,ssq}-sources.js：
  //   本地服务器经同源代理（/dlt-api 或 /ssq-api）走官方接口，其余环境直连或 JSONP，并可降级到仓库数据文件。
  var Sources = cfg.Sources;
  var IS_LOCAL = location.protocol === 'file:' ||
    location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  var EP = NET.endpoints(IS_LOCAL, location);
  var SAVE_URL = EP.saveUrl || null;

  // 本地文件（file://）只读检查用的云端地址：GitHub Pages 已开启 CORS。
  // 页面绝不写本地数据文件；点击「立即更新」只把新数据放进浏览器缓存。
  var REMOTE_BASE = 'https://ha0329.github.io/DaLeTou-Analysis/';
  var REMOTE_LATEST_URL = REMOTE_BASE + 'latest.json';
  var REMOTE_DATA_URL = REMOTE_BASE + D.name;

  function setUpdateUI(running, pct, text) {
    var btn = $('btnUpdate');
    if (btn) {
      btn.disabled = running;
      btn.textContent = running ? '更新中…' : '在线更新';
    }
    if ($('btnSaveData')) $('btnSaveData').disabled = running;
    if ($('updateBar')) $('updateBar').hidden = !running;
    if (running) {
      if ($('updateFill')) $('updateFill').style.width = Math.max(1, Math.min(100, pct || 5)) + '%';
      if ($('updateText')) $('updateText').textContent = text || '正在检查最新数据…';
    }
  }

  // 抓取 + 合并（供「在线更新」「写入数据」「数据诊所」共用）
  async function fetchAndMerge() {
    if (!Sources) throw new Error('数据源模块未加载（js/' + GAME.id + '-sources.js）');
    var progress = function (done, total, sourceId) {
      var name = (NET.sourceNames && NET.sourceNames[sourceId]) || sourceId;
      setUpdateUI(true, total ? Math.min(99, Math.round(done / total * 100)) : 6, name + '：已获取 ' + done + ' 期');
    };
    var opts = {
      existingRows: state.rows,
      jsonp: true,
      maxNewPages: NET.maxNewPages,
      timeout: IS_LOCAL ? 20000 : 12000,
      onProgress: progress,
      onSourceError: function (id, err) {
        if (IS_LOCAL) console.warn('[' + cfg.logTag + '] 数据源 ' + id + ' 不可用：' + err.message);
      }
    };
    var extra = EP.updateArgs || {};
    Object.keys(extra).forEach(function (k) { opts[k] = extra[k]; });
    var res = await Sources.update(opts);
    return {
      rows: res.rows,
      added: res.added,
      source: res.source,
      sourceName: res.sourceName,
      empty: res.mode === 'none'
    };
  }

  // 仓库兜底：从同源加载最新数据文件（由 GitHub Action 定时更新），绕开 CORS
  function loadLatestDataJs() {
    return new Promise(function (resolve, reject) {
      var old = window[D.rowsVar];
      var script = document.createElement('script');
      script.src = D.name + '?t=' + Date.now();
      var done = false;
      script.onload = function () {
        if (done) return;
        done = true;
        if (script.parentNode) script.parentNode.removeChild(script);
        if (!window[D.rowsVar] || !window[D.rowsVar].length) {
          window[D.rowsVar] = old;
          reject(new Error(D.name + ' 数据为空'));
          return;
        }
        resolve(window[D.rowsVar]);
      };
      script.onerror = function () {
        if (done) return;
        done = true;
        if (script.parentNode) script.parentNode.removeChild(script);
        window[D.rowsVar] = old;
        reject(new Error(D.name + ' 加载失败'));
      };
      document.head.appendChild(script);
      setTimeout(function () {
        if (done) return;
        done = true;
        if (script.parentNode) script.parentNode.removeChild(script);
        window[D.rowsVar] = old;
        reject(new Error(D.name + ' 加载超时'));
      }, 15000);
    });
  }

  // file:// 专用：只读检查云端 latest.json，不拉完整数据、不写本地文件。
  function fetchWithTimeout(url, ms) {
    if (typeof AbortController === 'undefined') return fetch(url, { cache: 'no-store' });
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, ms);
    return fetch(url, { cache: 'no-store', signal: ctrl.signal }).then(function (res) {
      clearTimeout(timer);
      return res;
    }, function (err) {
      clearTimeout(timer);
      throw err;
    });
  }

  function checkRemoteLatest() {
    return fetchWithTimeout(REMOTE_LATEST_URL + '?t=' + Date.now(), 12000).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    }).then(function (manifest) {
      var info = manifest && manifest[NET.latestKey];
      if (!info || !info.latest) return;
      var curLatest = String((state.rows[0] && state.rows[0][0]) || '');
      var newLatest = String(info.latest);
      if (!newLatest || newLatest <= curLatest) return;
      remotePending = {
        latest: newLatest,
        latestDate: String(info.latestDate || ''),
        count: Number(info.count) || 0,
        at: Date.now()
      };
      toast('发现新数据（云端已更新至第 ' + newLatest + ' 期）', null,
        { label: '立即更新', onClick: applyRemoteUpdate });
    }).catch(function () { /* 离线 / CORS / 网络异常时静默，不打扰本地使用 */ });
  }

  // 只读同步：拉取云端 data.js → 写入浏览器缓存。绝不修改本地 data.js。
  async function applyRemoteUpdate() {
    if (btnBusy) { toast('⏳ 正在更新，请稍候…', null); return; }
    btnBusy = true;
    setUpdateUI(true, 12, '正在获取云端最新数据…');
    try {
      var res = await fetchWithTimeout(REMOTE_DATA_URL + '?t=' + Date.now(), 20000);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      var text = await res.text();
      var rows = Shared.parseDataFileText(text);
      Shared.assertRows(rows, { min: 100 });
      var curLatest = String((state.rows[0] && state.rows[0][0]) || '');
      var newLatest = String((rows[0] && rows[0][0]) || '');
      if (!newLatest || newLatest <= curLatest) {
        remotePending = null;
        toast('✅ 已是最新：第 ' + state.rows[0][0] + ' 期（' + state.rows[0][1] + '）', true);
        return;
      }
      var now = Date.now();
      setData(rows, { source: 'remote', sourceName: '云端最新数据', fetchedAt: now });
      writeCache(rows, now);
      remotePending = null;
      toast('✅ 已更新至第 ' + rows[0][0] + ' 期（' + rows[0][1] + '），共 ' + rows.length +
        ' 期。已写入浏览器缓存，本地' + D.name + '未修改', true);
    } catch (e) {
      toast('❌ 获取云端数据失败：' + e.message + '。本地数据未受影响', false);
    } finally {
      btnBusy = false;
      setUpdateUI(false);
    }
  }

  // 应用自动检查已抓到的数据（不再重复请求；数据源瞬时失败时也能立即更新）
  function applyPendingUpdate() {
    var p = pendingUpdate;
    if (!p || !Array.isArray(p.rows) || !p.rows.length) { doUpdate(); return; }
    if (btnBusy) { toast('⏳ 正在更新，请稍候…', null); return; }
    pendingUpdate = null;

    var curLatest = String((state.rows[0] && state.rows[0][0]) || '');
    var newLatest = String((p.rows[0] && p.rows[0][0]) || '');
    if (!newLatest || newLatest <= curLatest) {
      toast('✅ 已是最新：第 ' + state.rows[0][0] + ' 期（' + state.rows[0][1] + '），无需更新', true);
      return;
    }

    btnBusy = true;
    setUpdateUI(true, 96, '正在应用已获取的新数据…');
    setTimeout(function () {
      try {
        var now = Date.now();
        var added = p.added == null ? Math.max(0, p.rows.length - state.rows.length) : p.added;
        setData(p.rows, {
          source: p.source || 'online',
          sourceName: p.sourceName || cfg.onlineName,
          fetchedAt: now
        });
        writeCache(p.rows, now);
        var suffix = p.source === 'repo'
          ? '（在线数据源不可用，取自仓库同步数据）'
          : (p.sourceName ? '（数据源：' + p.sourceName + '）' : '');
        toast('✅ ' + (added > 0 ? '新增 ' + added + ' 期，' : '') +
          '已更新至第 ' + p.rows[0][0] + ' 期（' + p.rows[0][1] + '），共 ' + p.rows.length + ' 期' + suffix, true);
      } catch (e) {
        toast('❌ 应用新数据失败：' + e.message, false);
      } finally {
        btnBusy = false;
        setUpdateUI(false);
      }
    }, 30);
  }

  // 快速「已是最新」判断：
  // 数据已经覆盖最近一次开奖时，先比对本目录 latest.json（几百字节），一致就不再直连数据源——
  // 线上点一次「在线更新」从十几秒降到一瞬间。只要数据落后于最近开奖时间、
  // 或者 latest.json 拿不到 / 没有本彩种的键，就照常走完整更新流程，绝不会漏掉新开奖。
  function fetchManifestInfo() {
    return fetchWithTimeout('latest.json?t=' + Date.now(), 4000).then(function (res) {
      if (!res || !res.ok) return null;
      return res.json();
    }).then(function (manifest) {
      var info = manifest && manifest[NET.latestKey];
      if (!info || !info.latest) return null;
      return info;
    }).catch(function () { return null; });
  }

  function isDataCurrentBySchedule() {
    if (!state.rows || !state.rows.length || !Shared.prevDrawInfo || !Shared.fmtDate) return false;
    var pv = Shared.prevDrawInfo();
    if (!pv || !pv.time) return false;
    return String(state.rows[0][1] || '') >= Shared.fmtDate(pv.time);
  }

  async function doUpdate() {
    if (btnBusy) { toast('⏳ 正在更新，请稍候…', null); return; }
    // 大乐透（fileStrategy='remote'）：file:// 没有本地服务器，不能写盘、也不应请求 127.0.0.1，改为只读同步云端数据。
    // 双色球（fileStrategy='online-first'）：file:// 也先尝试 JSONP 接口，失败再读同目录数据文件兜底。
    if (NET.fileStrategy === 'remote' && location.protocol === 'file:') { await applyRemoteUpdate(); return; }
    if (pendingUpdate && Date.now() - pendingUpdate.at < 120000) {
      applyPendingUpdate();
      return;
    }
    pendingUpdate = null;
    btnBusy = true;
    setUpdateUI(true, 2, '正在核对最新期号…');
    try {
      // 快速通道：数据已覆盖最近一次开奖 + latest.json 与本地期号一致 → 直接判定已是最新
      if (isDataCurrentBySchedule()) {
        var minfo = await fetchManifestInfo();
        var curIssue = String((state.rows[0] && state.rows[0][0]) || '');
        if (minfo && String(minfo.latest) <= curIssue) {
          toast('✅ 已是最新：第 ' + state.rows[0][0] + ' 期（' + state.rows[0][1] + '），无需再访问数据源', true);
          return;
        }
      }
      setUpdateUI(true, 4, '正在连接数据源…');
      var rows = null, added = 0, via = 'online', srcName = '';
      var curLatest = String((state.rows[0] && state.rows[0][0]) || '');

      try {
        var res = await fetchAndMerge();
        if (res.empty) {
          if (NET.emptySetsOnline) {
            // 在线源确认已是最新时，也要把数据角标切到在线源，
            // 否则页面会一直显示「仓库同步」，看起来仍像是从仓库更新。
            setData(res.rows, { source: 'online', sourceName: res.sourceName || cfg.onlineName, fetchedAt: Date.now() });
            toast('✅ 已是最新：第 ' + state.rows[0][0] + ' 期（' + state.rows[0][1] + '），数据源：' + (res.sourceName || cfg.onlineName), true);
          } else {
            toast('✅ 已是最新：第 ' + state.rows[0][0] + ' 期（' + state.rows[0][1] + '），无需更新', true);
          }
          return;
        }
        rows = res.rows;
        added = res.added;
        srcName = res.sourceName;
      } catch (apiErr) {
        // 在线数据源都不可用时，退回同源数据文件（由 GitHub Action 定时同步，可能略旧）
        if (!NET.allowRepoFallback(IS_LOCAL, location)) throw apiErr;
        setUpdateUI(true, 30, '在线数据源暂时不可用，改用仓库已同步的数据…');
        var latest = await loadLatestDataJs();
        var newLatest = String((latest[0] && latest[0][0]) || '');
        if (newLatest <= curLatest) {
          toast('✅ 已是最新：第 ' + state.rows[0][0] + ' 期（' + state.rows[0][1] + '），无需更新', true);
          return;
        }
        rows = latest;
        added = Math.max(0, latest.length - state.rows.length);
        via = 'repo';
      }

      var now = Date.now();
      setData(rows, via === 'repo'
        ? { source: 'repo', sourceName: '仓库同步数据', fetchedAt: now }
        : { source: 'online', sourceName: srcName || cfg.onlineName, fetchedAt: now });
      writeCache(rows, now);
      toast('✅ ' + (added > 0 ? '新增 ' + added + ' 期，' : '') + '已更新至第 ' + rows[0][0] + ' 期（' + rows[0][1] + '），共 ' + rows.length + ' 期' +
        (via === 'repo' ? '（在线数据源不可用，取自仓库同步数据）' : '（数据源：' + (srcName || cfg.onlineName) + '）'), true);
    } catch (e) {
      var msg = e.message;
      if (e instanceof TypeError || /failed to fetch/i.test(msg) || /均不可用/.test(msg)) {
        msg = IS_LOCAL
          ? (location.protocol === 'file:' ? cfg.netErrorLocalFile : cfg.netErrorLocalServer)
          : '无法连接在线数据源，且仓库同步数据不可用。请检查网络后重试；当前仍按已有数据显示';
      }
      toast('❌ 更新失败：' + msg, false);
    } finally {
      btnBusy = false;
      setUpdateUI(false);
    }
  }

  async function doSaveData() {
    if (btnBusy) return;
    if (location.protocol === 'file:') {
      toast('本地文件模式不能写回 ' + D.name + '。点「在线更新」只会更新浏览器缓存；需要写盘请用「启动页面.bat」长期运行本地服务器', false);
      return;
    }
    if (!IS_LOCAL) {
      toast('💡 GitHub Pages 为纯静态站点，无法写回 ' + D.name + '。点「在线更新」即可实时获取最新开奖并缓存到浏览器本地；若想改写数据文件，请克隆仓库后本地运行「启动页面.bat」', false);
      return;
    }
    btnBusy = true;
    setUpdateUI(true, 2, '正在连接数据源…');
    try {
      var res = await fetchAndMerge();
      if (res.empty) { toast('✅ 已是最新：第 ' + state.rows[0][0] + ' 期（' + state.rows[0][1] + '），' + D.name + ' 无需更新', true); return; }
      var now = Date.now();
      var body = NET.savePayload === 'wrapped'
        ? { rows: res.rows, sourceName: res.sourceName || '在线更新' }
        : res.rows;
      var resp = await fetch(SAVE_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      var j = await resp.json();
      if (!resp.ok || !j.ok) throw new Error(j.error || ('HTTP ' + resp.status));
      setData(res.rows, { source: 'online', sourceName: res.sourceName || '在线数据', fetchedAt: now });
      writeCache(res.rows, now);
      toast('✅ 新增 ' + res.added + ' 期并写入 ' + D.name + '：已更新至第 ' + res.rows[0][0] + ' 期，共 ' + res.rows.length + ' 期', true);
    } catch (e) {
      var msg = e.message;
      if (e instanceof TypeError || /failed to fetch/i.test(msg)) {
        msg = '请通过「启动页面.bat」打开本页（本地服务器模式）后再使用「' + (cfg.saveLabel || '写入数据') + '」';
      }
      toast('❌ 写入失败：' + msg, false);
    } finally {
      btnBusy = false;
      setUpdateUI(false);
    }
  }

  function doReset() {
    clearCache();
    pendingUpdate = null;
    remotePending = null;
    setData(INITIAL_RAW, { source: 'builtin', fetchedAt: null });
    toast('已恢复 ' + D.name + ' 内置数据（' + INITIAL_RAW.length + ' 期，可在联网时点「在线更新」获取最新）', true);
  }

  // 统计范围三种形态：0 = 全部历史；数字 = 近 N 期；字符串 'after:YYYY-MM-DD' = 该日期之后（剔除早期异常数据）
  function isAfterRange(r) { return typeof r === 'string' && r.indexOf('after:') === 0; }
  function sliceByRange(rows, range) {
    if (isAfterRange(range)) {
      var cut = range.slice(6), end = rows.length;
      for (var i = 0; i < rows.length; i++) { if (String(rows[i][1]) <= cut) { end = i; break; } }
      return end > 0 ? rows.slice(0, end) : rows;
    }
    var r = +range || 0;
    return (r && r < rows.length) ? rows.slice(0, r) : rows;
  }
  function rangeLabel(range, withN) {
    if (isAfterRange(range)) return range.slice(6) + ' 之后' + (withN ? ' ' + S.n + ' 期' : '');
    if (+range) return '近 ' + (withN ? S.n : (+range)) + ' 期';
    return withN ? '全部 ' + S.n + ' 期' : '全部历史';
  }

  function updateChip() {
    var m = state.meta, rows = state.rows;
    var srcName = m.source === 'online' ? (m.sourceName || '官网实时') :
      m.source === 'repo' ? '仓库同步' : m.source === 'remote' ? '云端最新数据' :
      m.source === 'cache' ? '本地缓存' : '内置数据';
    var shortName = m.source === 'online'
      ? (cfg.shortOnlineRe.test(m.sourceName || '') ? cfg.shortOnlineHit : cfg.shortOnlineMiss)
      : (m.source === 'repo' ? '仓库同步' : m.source === 'remote' ? '云端最新' :
        m.source === 'cache' ? '本地缓存' : '内置数据');
    var chip = $('dataChip');
    chip.textContent = shortName + ' · ' + rows.length + ' 期' + (dataUpdateLabel() !== '—' ? ' · 更新 ' + dataUpdateLabel() : '');
    chip.className = 'data-chip ' + (m.source === 'cache' ? 'cache' : (m.source === 'online' || m.source === 'repo' || m.source === 'remote') ? 'online' : '');
    chip.title = '数据来源：' + srcName + '；最新一期：第 ' + rows[0][0] + ' 期（' + rows[0][1] + '）' +
      (m.fetchedAt ? '；更新时间：' + fmtTime(m.fetchedAt) : '') +
      '；当前统计范围：' + rangeLabel(state.range, true) +
      '。点击查看数据诊所';
  }

  // 页脚数据指纹：当前数据集全部期次的 SHA-256 前 16 位（与统计范围无关；数据一改指纹即变）
  function updateFingerprint() {
    var el = $('dataFingerprint');
    if (!el || !state.rows || !state.rows.length) return;
    var fp = Shared.sha256Hex(JSON.stringify(state.rows)).slice(0, 16);
    el.textContent = '数据指纹 SHA-256 ' + fp;
    el.title = '当前数据集全部 ' + state.rows.length + ' 期（第 ' + state.rows[state.rows.length - 1][0] + '–' + state.rows[0][0] + ' 期）的 SHA-256 前 16 位（完整值 ' + fp + '…）：任何一期被增删改，指纹都会变化，可用来核对两份数据是否一致。';
  }

  // 按钮提示随环境变化：让用户清楚「在线更新」实际会访问哪个数据源
  function updateDataSourceHint() {
    var btn = $('btnUpdate');
    if (!btn) return;
    if (location.protocol === 'file:') {
      btn.title = cfg.hints.file;
    } else if (IS_LOCAL) {
      btn.title = cfg.hints.local;
    } else {
      btn.title = cfg.hints.remote;
    }
  }

  // ---------- 数据 / 统计范围 ----------
  function rebuildStats() {
    rangeRows = sliceByRange(state.rows, state.range);
    S = (rangeRows.length < state.rows.length) ? Core.computeAll(rangeRows) : SAll;
    // 选中号码若超出后区范围（不会发生）或数据变化后仍有效则保留
    if (!selNum) selNum = { zone: 'f', num: S.frontFreqList[0].num };
  }

  // 仅应用数据与统计量，不触发渲染（初始化阶段由插件宿主统一渲染）
  function applyData(rows, meta) {
    state.rows = rows;
    state.meta = meta;
    window[GAME.globals.currentRows] = rows;
    SAll = Core.computeAll(rows);
    rebuildStats();
    updateFingerprint();
  }

  function setData(rows, meta) {
    applyData(rows, meta);
    renderAll();
    updateChip();
  }

  function setRange(v) {
    state.range = isAfterRange(v) ? String(v) : (+v || 0);
    store(RANGE_KEY, state.range);
    rebuildStats();
    renderAll();
    updateChip();
  }

  // ---------- 阶段 6：插件宿主（内核只保留服务装配与调度入口） ----------
  function initPluginHost() {
    pluginHost = null;
    if (!root.FeatureRegistry || !root.PluginHost || !root.BuiltInPlugins) return;
    try {
      var saved = recall(PLUGIN_KEY, []);
      var reg = root.FeatureRegistry.create({
        permissions: root.FeatureRegistry.PERMISSIONS.slice(),
        context: { game: cfg.logTag || GAME.name || '' }
      });
      pluginHost = root.PluginHost.create({
        registry: reg,
        permissions: root.FeatureRegistry.PERMISSIONS.slice(),
        disabled: Array.isArray(saved) ? saved : [],
        storage: { set: function (ids) { store(PLUGIN_KEY, ids); } },
        api: {
          state: function () { return state; },
          stats: function () { return S; },
          allStats: function () { return SAll; },
          core: function () { return Core; },
          shared: function () { return Shared; },
          charts: function () { return Charts; },
          toast: function (msg, ok, action) { toast(msg, ok, action); }
        }
      });
      pluginHost.provide('renderers', {
        renderOverview: function () { buildOverview(); buildHero(); buildLatest(); buildPoolTrend(); },
        bindOverview: function () { return null; },
        renderFrequency: function () {
          buildFreq(); buildOmitTables(); buildSum(); buildDist(); buildSpan(); buildRepeat(); buildMod3();
          if (BZ) buildBackzone();
        },
        bindFrequency: function () { return bindFrequencyEvents(); },
        renderVisualization: function () { buildTrendGrids(); buildMatrix(); buildCooccur(); },
        bindVisualization: function () { return bindVisualizationEvents(); },
        renderPrize: function () { buildCombos(); buildPrize(); },
        renderPrediction: function () { buildPrediction(); },
        bindPrediction: function () { return bindPredictionEvents(); },
        renderRandomnessLab: function () { buildRandomnessLab(); },
        bindRandomnessLab: function () { return bindRandomnessLabEvents(); },
        renderRecords: function () { renderRecords(); },
        bindRecords: function () { return bindRecordsEvents(); },
        setupPick: function () { initPickLab(); },
        bindPick: function () { return bindPickEvents(); },
        setupCheck: function () { if (Check) Check.init(); }
      });
      root.BuiltInPlugins.definitions().forEach(function (def) { pluginHost.define(def); });
    } catch (e) {
      pluginHost = null;
      console.error('插件宿主启动失败，页面退回传统渲染模式：', e);
    }
  }

  function startPluginHost() {
    if (!pluginHost) {
      if (Check) Check.init();
      initPickLab();
    } else {
      var res = pluginHost.start();
      if (res && res.failed && res.failed.length) console.error('部分插件启动失败：', res.failed);
    }
    renderAll();
  }

  // ---------- 插件中心（平台级控制台：搜索 / 筛选 / 开关 / 全部启用） ----------
  var PLUGIN_ICONS = {
    'overview-workbench': { g: '📊', tone: 'blue' },
    'frequency-analysis': { g: '🔢', tone: 'red' },
    'visualization-core': { g: '📈', tone: 'blue' },
    'prize-tools': { g: '🏆', tone: 'green' },
    'experiment-lab': { g: '🧪', tone: 'green' },
    'history-records': { g: '🗂️', tone: 'slate' },
    'pick-lab-tool': { g: '🎯', tone: 'red' },
    'number-check': { g: '🔍', tone: 'blue' },
    'randomness-lab': { g: '🎲', tone: 'green' }
  };
  var PLUGIN_CATS = { analysis: '分析', 'data-source': '数据源', experiment: '实验', visualization: '可视化', tool: '工具' };
  var PLUGIN_STATES = { active: '运行中', disabled: '已停用', error: '异常', registered: '已登记' };

  function pluginCardHtml(p, nameMap) {
    var deps = Object.keys(p.requires || {});
    var icon = PLUGIN_ICONS[p.id] || { g: '🧩', tone: 'slate' };
    var st = (p.state === 'active' || p.state === 'disabled' || p.state === 'error') ? p.state : 'registered';
    var enabled = st === 'active';
    var stateLabel = PLUGIN_STATES[st] || st;
    var switchTitle = enabled ? '点击停用' : (st === 'error' ? '点击重试' : '点击启用');
    var switchLabel = enabled ? '停用插件：' : (st === 'error' ? '重试插件：' : '启用插件：');
    // 面向普通用户只留：图标 / 名称 / 状态 / 一句话描述 / 分类标签 / 开关；
    // 插件 ID、版本、声明权限、依赖与渲染耗时收进「技术详情」，需要排查时再展开。
    var catTag = '<div class="wb-plugin-tags"><span class="wb-plugin-tag wb-plugin-tag-cat">' + esc(PLUGIN_CATS[p.category] || p.category) + '</span></div>';
    var techTags = '';
    (p.permissions || []).forEach(function (perm) {
      techTags += '<span class="wb-plugin-tag" title="声明权限">' + esc(perm) + '</span>';
    });
    deps.forEach(function (depId) {
      techTags += '<span class="wb-plugin-tag wb-plugin-tag-dep" title="' + esc(depId) + '">依赖 ' + esc(nameMap[depId] || depId) + '</span>';
    });
    var statHtml = p.hasRender
      ? '<span class="wb-plugin-stat">最近渲染 ' + (p.lastRenderMs || 0) + ' ms</span><span class="wb-plugin-stat">累计 ' + (p.renderCount || 0) + ' 次</span>'
      : '<span class="wb-plugin-stat">按需交互</span><span class="wb-plugin-stat">无独立渲染输出</span>';
    return '<article class="wb-plugin-card' + (st === 'error' ? ' is-error' : '') + (st === 'disabled' ? ' is-off' : '') + '" data-plugin-card="' + esc(p.id) + '">' +
      '<div class="wb-plugin-head">' +
        '<span class="wb-plugin-icon tone-' + icon.tone + '" aria-hidden="true">' + icon.g + '</span>' +
        '<div class="wb-plugin-idbox">' +
          '<div class="wb-plugin-name-row"><h3 class="wb-plugin-name">' + esc(p.name) + '</h3>' +
          '<span class="wb-plugin-state st-' + st + '"><i aria-hidden="true"></i>' + esc(stateLabel) + '</span></div>' +
        '</div>' +
        '<button type="button" class="wb-switch' + (enabled ? ' is-on' : '') + '" role="switch" aria-checked="' + (enabled ? 'true' : 'false') + '" aria-label="' + switchLabel + esc(p.name) + '" title="' + switchTitle + '" data-plugin-toggle="' + esc(p.id) + '"><span class="wb-switch-thumb" aria-hidden="true"></span></button>' +
      '</div>' +
      '<p class="wb-plugin-desc">' + esc(p.description) + '</p>' +
      catTag +
      (p.errorCount ? '<div class="wb-plugin-error">异常 ' + p.errorCount + ' 次' + (p.lastError ? '：' + esc(p.lastError) : '') + '</div>' : '') +
      '<details class="wb-plugin-more"><summary>技术详情</summary>' +
        '<div class="wb-plugin-id">' + esc(p.id) + ' · v' + esc(p.version) + '</div>' +
        (techTags ? '<div class="wb-plugin-tags">' + techTags + '</div>' : '') +
        '<div class="wb-plugin-foot">' + statHtml + '</div>' +
      '</details>' +
      '</article>';
  }

  function renderPluginCardsHtml(plugins, nameMap) {
    var q = pluginQuery.trim().toLowerCase();
    var list = plugins.filter(function (p) {
      if (pluginFilter === 'active' && p.state !== 'active') return false;
      if (pluginFilter === 'disabled' && p.state !== 'disabled') return false;
      if (pluginFilter === 'error' && p.state !== 'error') return false;
      if (!q) return true;
      var depText = Object.keys(p.requires || {}).map(function (d) { return d + ' ' + (nameMap[d] || ''); }).join(' ');
      var hay = [p.id, p.name, p.description, PLUGIN_CATS[p.category] || p.category, (p.permissions || []).join(' '), depText].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
    if (!list.length) {
      return '<div class="wb-plugin-empty">' +
        '<div class="wb-plugin-empty-ico" aria-hidden="true">🔍</div>' +
        '<div class="wb-plugin-empty-title">没有匹配的插件</div>' +
        '<p class="wb-plugin-empty-desc">当前搜索或筛选条件下没有插件，<button type="button" class="wb-plugin-linkbtn" data-plugin-clear="1">清除搜索与筛选</button></p>' +
        '</div>';
    }
    return list.map(function (p) { return pluginCardHtml(p, nameMap); }).join('');
  }

  function renderPluginCenter() {
    var box = $('pluginRegistry');
    if (!box) return;
    if (!pluginHost) {
      box.innerHTML = '<p class="wb-plugin-empty">插件宿主模块不可用，当前页面按传统渲染模式运行。</p>';
      return;
    }
    var plugins = pluginHost.snapshot();
    var sum = pluginHost.summary();
    var nameMap = {};
    plugins.forEach(function (p) { nameMap[p.id] = p.name; });
    var counts = { all: plugins.length, active: 0, disabled: 0, error: 0 };
    plugins.forEach(function (p) {
      if (p.state === 'active') counts.active += 1;
      else if (p.state === 'disabled') counts.disabled += 1;
      else if (p.state === 'error') counts.error += 1;
    });
    var chipDefs = [
      { k: 'all', label: '全部' },
      { k: 'active', label: '运行中' },
      { k: 'disabled', label: '已停用' },
      { k: 'error', label: '异常' }
    ];
    var chips = chipDefs.map(function (c) {
      var on = pluginFilter === c.k;
      return '<button type="button" class="wb-plugin-chip' + (on ? ' is-active' : '') + '" data-plugin-filter="' + c.k + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
        esc(c.label) + '<span class="wb-plugin-chip-n">' + counts[c.k] + '</span></button>';
    }).join('');
    var resetBtn = counts.disabled
      ? '<button type="button" class="wb-plugin-reset" data-plugin-reset="1">全部启用</button>'
      : '';
    box.innerHTML =
      '<div class="wb-plugin-bar">' +
        '<div class="wb-plugin-title"><span class="wb-plugin-heading">内置插件</span>' +
        '<span class="wb-plugin-count" aria-live="polite">' + sum.active + ' / ' + sum.total + ' 个运行中 · 宿主调度 · 仅受控扩展，不执行第三方在线脚本</span></div>' +
        resetBtn +
      '</div>' +
      '<div class="wb-plugin-controls">' +
        '<label class="wb-plugin-search">' +
          '<svg class="wb-plugin-search-ico" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="M16.5 16.5 21 21"></path></svg>' +
          '<input type="search" class="wb-plugin-search-input" data-plugin-search="1" placeholder="搜索插件名称、功能或权限…" aria-label="搜索插件" autocomplete="off" spellcheck="false" value="' + esc(pluginQuery) + '">' +
        '</label>' +
        '<div class="wb-plugin-filters" role="group" aria-label="按状态筛选插件">' + chips + '</div>' +
      '</div>' +
      '<div class="wb-plugin-grid" id="pluginCards">' + renderPluginCardsHtml(plugins, nameMap) + '</div>';
  }

  // 搜索输入时只刷新卡片区，不重建搜索框，避免输入失焦
  function refreshPluginCards() {
    var grid = $('pluginCards');
    if (!grid || !pluginHost) return;
    var plugins = pluginHost.snapshot();
    var nameMap = {};
    plugins.forEach(function (p) { nameMap[p.id] = p.name; });
    grid.innerHTML = renderPluginCardsHtml(plugins, nameMap);
  }

  // 启用插件时自动按依赖链先启用所需前置插件（平台级交互：不再要求用户手动逐个启用）
  function enablePluginWithDeps(id, extra) {
    var snapshot = pluginHost.getSnapshot(id);
    if (!snapshot) return { ok: false, reason: '插件不存在：' + id };
    var reqs = Object.keys(snapshot.requires || {});
    for (var i = 0; i < reqs.length; i++) {
      var depId = reqs[i];
      var dep = pluginHost.getSnapshot(depId);
      if (dep && !dep.enabled) {
        var r = enablePluginWithDeps(depId, extra);
        if (!r.ok) return r;
        if (extra.indexOf(depId) < 0) extra.push(depId);
      }
    }
    return pluginHost.setEnabled(id, true);
  }

  function togglePlugin(id) {
    if (!pluginHost) return;
    var before = pluginHost.getSnapshot(id);
    if (!before) return;
    var res;
    var extra = [];
    if (before.enabled) {
      res = pluginHost.setEnabled(id, false);
    } else {
      res = enablePluginWithDeps(id, extra);
    }
    if (!res.ok) {
      toast(res.reason || '插件操作失败', false);
    } else {
      var extraNames = extra.map(function (depId) {
        var s = pluginHost.getSnapshot(depId);
        return s ? s.name : depId;
      });
      var toastMsg = (before.enabled ? '已停用插件：' : '已启用插件：') + before.name +
        (extraNames.length ? '（已自动启用依赖：' + extraNames.join('、') + '）' : '');
      if (before.enabled) {
        // 误关了一个面板时，不用翻回插件中心：提示条上直接给「撤销」
        toast(toastMsg, true, { label: '撤销', onClick: function () { togglePlugin(id); } });
      } else {
        toast(toastMsg, true);
      }
    }
    renderPluginCenter();
  }

  function bindPluginCenter() {
    var box = $('pluginRegistry');
    if (!box || !box.addEventListener) return;
    box.addEventListener('click', function (ev) {
      var t = ev.target;
      var btn = (t && t.closest) ? t.closest('button') : null;
      if (!btn || !btn.getAttribute) return;
      if (btn.getAttribute('data-plugin-reset')) {
        if (!pluginHost) return;
        var res = pluginHost.enableAll();
        var allOk = res.every(function (x) { return x.result && x.result.ok; });
        renderAll();
        toast(allOk ? '已启用全部插件' : '部分插件启用失败，请检查插件状态', allOk);
        return;
      }
      var filterId = btn.getAttribute('data-plugin-filter');
      if (filterId) {
        pluginFilter = filterId;
        renderPluginCenter();
        return;
      }
      if (btn.getAttribute('data-plugin-clear')) {
        pluginQuery = '';
        pluginFilter = 'all';
        renderPluginCenter();
        return;
      }
      var id = btn.getAttribute('data-plugin-toggle');
      if (id) togglePlugin(id);
    });
    box.addEventListener('input', function (ev) {
      var t = ev.target;
      if (!t || !t.getAttribute || t.getAttribute('data-plugin-search') === null) return;
      pluginQuery = String(t.value || '');
      refreshPluginCards();
    });
    box.addEventListener('keydown', function (ev) {
      var t = ev.target;
      if (!t || !t.getAttribute || t.getAttribute('data-plugin-search') === null) return;
      if (ev.key === 'Escape') {
        pluginQuery = '';
        t.value = '';
        refreshPluginCards();
      }
    });
  }

  // ---------- 概览卡片 ----------
  function buildOverview() {
    var first = S.firstDraw, last = S.lastDraw;
    var years = ((new Date(last[1]) - new Date(first[1])) / (365.25 * 24 * 3600 * 1000)).toFixed(1);
    var hot3f = S.frontFreqList.slice(0, 3), hot3b = S.backFreqList.slice(0, 3);
    var fmax = S.frontOmit.reduce(function (a, b) { return b.curOmit > a.curOmit ? b : a; });
    var bmax = S.backOmit.reduce(function (a, b) { return b.curOmit > a.curOmit ? b : a; });
    var poolVals = state.rows.slice(0, S.n).map(function (d) { return Number(d[4]) || 0; }).filter(function (v) { return v > 0; });
    var latestCtx = Shared.buildLatestContext(state.rows, state.meta);
    var curPool = latestCtx ? latestCtx.afterPool : 0;
    var nextIssue = latestCtx ? latestCtx.nextIssue : '';
    var nextUpgraded = latestCtx ? latestCtx.nextUpgraded : false;

    var cards = [
      { k: '数据总期数', v: state.rows.length + ' 期', s: '第 ' + state.rows[state.rows.length - 1][0] + ' 期 至 第 ' + state.rows[0][0] + ' 期' },
      { k: '统计范围', v: rangeLabel(state.range, true), s: '第 ' + first[0] + ' 期（' + first[1] + '）~ 第 ' + last[0] + ' 期（' + last[1] + '）' },
      { k: '时间跨度', v: first[1].slice(0, 4) + ' ~ ' + last[1].slice(0, 4), s: '约 ' + years + ' 年' },
      { k: FL + '平均和值', v: S.sumStats.avg, s: '区间 ' + S.sumStats.min + ' ~ ' + S.sumStats.max + '，中位数 ' + S.sumStats.median + '，标准差 ' + S.sumStats.std },
      { k: FL + '平均跨度', v: S.spanStats.avg, s: '区间 ' + S.spanStats.min + ' ~ ' + S.spanStats.max + '，中位数 ' + S.spanStats.median },
      { k: FL + '热号 TOP3', v: balls(hot3f.map(function (x) { return x.num; }), 'f'), s: '分别出现 ' + hot3f.map(function (x) { return x.count + ' 次'; }).join(' / ') },
      { k: BL + '热号 TOP3', v: balls(hot3b.map(function (x) { return x.num; }), 'b'), s: '分别出现 ' + hot3b.map(function (x) { return x.count + ' 次'; }).join(' / ') },
      { k: '当前遗漏最大', v: ball(fmax.num, 'f', true) + ' ' + ball(bmax.num, 'b', true), s: FL + ' ' + fmax.num + ' 已 ' + fmax.curOmit + ' 期未出，' + BL + ' ' + bmax.num + ' 已 ' + bmax.curOmit + ' 期未出' },
      HAS_UPGRADE
        ? { k: '当前奖池（上期开奖后）', v: curPool ? fmtYi(curPool) : '—', s: curPool ? ('第 ' + nextIssue + ' 期开奖前奖池；' + (nextUpgraded ? '≥8亿，固定奖按升级档' : '&lt;8亿，固定奖按基本档')) : '暂无奖池数据', cls: nextUpgraded ? 'big' : '' }
        : { k: '当前奖池（本期开奖后）', v: curPool ? fmtYi(curPool) : '—', s: curPool ? ('第 ' + nextIssue + ' 期开奖前奖池') : '早期数据未公布奖池', cls: 'big' },
      { k: '范围内最高奖池', v: poolVals.length ? fmtYi(Math.max.apply(null, poolVals)) : '—', s: poolVals.length ? '平均 ' + fmtYi(poolVals.reduce(function (a, c) { return a + c; }, 0) / poolVals.length) : '暂无奖池数据' }
    ];
    $('overview').innerHTML = cards.map(function (c) {
      return '<div class="card"><div class="k">' + c.k + '</div><div class="v ' + (c.cls || '') + '">' + c.v + '</div><div class="s">' + c.s + '</div></div>';
    }).join('');
  }

  // ---------- 最新一期 ----------
  function numStatTitle(zone, num) {
    var o = (zone === 'f' ? S.frontOmit : S.backOmit)[num - 1];
    return '号码 ' + pad2(num) + '：出现 ' + o.count + ' 次（' + o.freq + '%）· 当前遗漏 ' + o.curOmit + ' 期 · 平均遗漏 ' + o.avgOmit + ' 期';
  }

  function startCountdown(next) {
    if (countdownTimer) clearInterval(countdownTimer);
    if (!next) return;
    function tick() {
      var el = $('countdown'), sub = $('countdownSub'), heroEl = $('heroCountdown');
      var diff = next.time.getTime() - Date.now();
      var text, subText;
      if (diff <= 0) {
        text = '开奖进行中…';
        subText = '开奖时间：' + next.label + ' ' + DRAW_TIME;
      } else {
        var sec = Math.floor(diff / 1000);
        text = Math.floor(sec / 86400) + ' 天 ' + pad2(Math.floor(sec % 86400 / 3600)) + ':' + pad2(Math.floor(sec % 3600 / 60)) + ':' + pad2(sec % 60);
        subText = '开奖时间：' + next.label + ' ' + DRAW_TIME + '（' + SALE_CUTOFF + ' 停售）';
      }
      if (el) el.textContent = text;
      if (sub) sub.textContent = subText;
      if (heroEl) heroEl.textContent = text;
    }
    tick();
    countdownTimer = setInterval(tick, 1000);
  }

  function buildAnnounceHTML(draw, extra) {
    var ctx = Shared.buildDrawContext(state.rows, draw[0], state.meta);
    var prizes = HAS_UPGRADE ? (draw[6] || []) : (ctx ? ctx.prizes : (draw[6] || []));
    var after = ctx ? ctx.afterPool : (Number(draw[4]) || 0);
    if (!prizes.length) {
      return HAS_UPGRADE
        ? '<p class="rules-note">该期开奖公告数据缺失（' + D.name + ' 未包含），请点击顶部「🔄 在线更新」获取完整公告。</p>'
        : '<p class="rules-note">该期开奖公告数据缺失（' + D.name + ' 未包含），早期期次仅保留号码与日期。</p>';
    }
    // 必须包在 .table-wrap 里：奖级表列多且 white-space:nowrap，窄屏下需要横向滚动，
    // 否则会把整个文档撑宽（移动端出现整页横向滚动条）。
    var html = '<div class="table-wrap"><table class="prize-table"><thead><tr><th>奖级</th><th>中奖注数</th><th>单注奖金</th><th>小计</th>' + (extra ? '<th class="hide-sm">备注</th>' : '') + '</tr></thead><tbody>';
    var totalCount = 0, totalMoney = 0;
    prizes.forEach(function (p) {
      var name = String(p[0]), cnt = Number(p[1]) || 0, amt = Number(p[2]) || 0;
      var sub = cnt * amt;
      totalCount += cnt; totalMoney += sub;
      var note = extra && /一等奖$/.test(name) ? '浮动奖金（按当期销量与奖池计算）' : '';
      html += '<tr><td>' + esc(name) + '</td><td>' + fmtNum(cnt) + '</td><td>' +
        (amt > 0 ? (amt >= 10000 ? (amt / 10000).toFixed(1) + ' 万元' : amt.toLocaleString('zh-CN') + ' 元') : '—') +
        '</td><td>' + fmtNum(sub) + ' 元</td>' + (extra ? '<td class="dim hide-sm">' + note + '</td>' : '') + '</tr>';
    });
    html += '<tr class="tt"><td>合计</td><td>' + fmtNum(totalCount) + ' 注</td><td>—</td><td>' + fmtNum(totalMoney) + ' 元</td>' + (extra ? '<td class="hide-sm"></td>' : '') + '</tr></tbody></table></div>';
    if (HAS_UPGRADE) {
      var pre = ctx ? ctx.prePool : (Number(draw[4]) || 0);
      var isNewRule = ctx ? ctx.isNewRule : String(draw[1]) >= Shared.NEW_RULE_DATE;
      var upgraded = ctx ? ctx.upgraded : (isNewRule && pre >= EIGHT_YI);
      var nextIssue = ctx ? ctx.nextIssue : String(Number(draw[0]) + 1);
      var nextUpgraded = ctx ? ctx.nextUpgraded : after >= EIGHT_YI;
      var note;
      if (isNewRule) {
        note = '本期（第 ' + esc(draw[0]) + ' 期）开奖前奖池 = 上期开奖后滚存 ' + fmtYi(pre) + '，' +
          (upgraded ? '≥8亿，本期三至七等奖按升级档兑付。' : '&lt;8亿，本期固定奖按基本档兑付。');
        if (after) {
          note += '本期开奖后滚存 ' + fmtYi(after) + '，即下一期（第 ' + esc(nextIssue) + ' 期）开奖前奖池，' +
            (nextUpgraded ? '≥8亿，下一期按升级档。' : '&lt;8亿，下一期按基本档。');
        }
      } else {
        note = '本期（第 ' + esc(draw[0]) + ' 期）开奖早于 2026 新规施行日，奖级为当时的旧规则（9 奖级）。' +
          (after ? '本期开奖后滚存 ' + fmtYi(after) + '。' : '');
      }
      html += '<p class="rules-note">' + note + '金额以中国体育彩票官网开奖公告为准。</p>';
      return html;
    }
    var fuyun = ctx ? ctx.fuyun : prizes.some(function (p) { return String(p[0]).indexOf('福运奖') >= 0; });
    html += '<p class="rules-note">' +
      (after && !extra ? '开奖后奖池滚存 ' + fmtYi(after) + '。' : '') +
      '双色球：红球 33 选 6、蓝球 16 选 1；一、二等奖浮动，三至六等奖固定' +
      (fuyun ? '；该期执行特别规定，福运奖 3+0 单注 5 元' : '') +
      '。金额以中国福利彩票官方公告为准。</p>';
    if (extra && after) {
      var nextIssue2 = ctx ? ctx.nextIssue : String(Number(draw[0]) + 1);
      var nextFuyun = ctx ? ctx.nextFuyun : (fuyun ? after >= Shared.FUYUN.stop : after >= Shared.FUYUN.start);
      var reason = ctx ? ctx.fuyunReason : (fuyun
        ? (after >= Shared.FUYUN.stop ? '本期已执行，开奖后奖池仍≥3亿元，下一期继续执行' : '本期已执行，但开奖后奖池<3亿元，下一期停止')
        : (after >= Shared.FUYUN.start ? '开奖后奖池≥15亿元，下一期启动' : '开奖后奖池<15亿元，下一期不启动'));
      html += '<p class="rules-note">本期开奖后奖池 ' + fmtYi(after) + '，为下一期（第 ' + esc(nextIssue2) + ' 期）开奖前奖池；福运奖' +
        (nextFuyun ? '预计执行' : '预计未执行') + '（' + reason + '）。以中国福利彩票官网公告为准。</p>';
    }
    return html;
  }

  function currentSourceLabel() {
    var m = state.meta || {};
    if (m.source === 'online') return m.sourceName || '在线实时';
    if (m.source === 'repo') return '仓库同步';
    if (m.source === 'cache') return '本地缓存';
    return (window[D.metaVar] && window[D.metaVar].sourceName) || '内置数据';
  }

  function buildHero() {
    var latestEl = $('heroLatest'), statsEl = $('heroStats');
    if (!latestEl && !statsEl) return;
    var latestCtx = Shared.buildLatestContext(state.rows, state.meta);
    var last = latestCtx ? latestCtx.latest : SAll.lastDraw;
    var prev = SAll.chrono[SAll.chrono.length - 2];
    var repeat = prev ? last[2].filter(function (n) { return prev[2].indexOf(n) >= 0; }) : [];
    var prize1 = null;
    (last[6] || []).forEach(function (p) { if (p[0] === '一等奖') prize1 = p; });
    var pool = latestCtx ? latestCtx.afterPool : (Number(last[4]) || 0);
    var sales = latestCtx ? latestCtx.sales : (Number(last[5]) || 0);
    var fb = last[2].map(function (n) { return ball(n, 'f', false, numStatTitle('f', n)); }).join('');
    var bb = last[3].map(function (n) { return ball(n, 'b', false, numStatTitle('b', n)); }).join('');
    if (latestEl) latestEl.innerHTML =
      '<div class="hl-top"><span class="hl-kicker">Latest Draw</span><span class="hl-issue">第 ' + esc(last[0]) + ' 期</span></div>' +
      '<div class="hl-balls">' + fb + '<span class="hl-divider"></span>' + bb + '</div>' +
      '<div class="hl-date">' + esc(last[1]) + ' · ' + Shared.weekdayName(last[1]) + ' · ' + (repeat.length ? '重号 ' + repeat.length + ' 个' : '无重号') + '</div>' +
      '<div class="hl-grid">' +
        '<div><span>本期开奖后奖池</span><b>' + (pool ? (pool / 1e8).toFixed(2) + '<small>亿</small>' : '—') + '</b></div>' +
        '<div><span>本期销量</span><b>' + (sales ? (sales / 1e8).toFixed(2) + '<small>亿</small>' : '—') + '</b></div>' +
        '<div><span>一等奖</span><b>' + (prize1 ? fmtNum(prize1[1]) + '<small>注</small>' : '—') + '</b></div>' +
      '</div>' +
      '<div class="hl-foot"><span>距下一期开奖</span><b id="heroCountdown">计算中…</b></div>';

    var years = ((new Date(last[1]) - new Date(SAll.firstDraw[1])) / (365.25 * 24 * 3600 * 1000)).toFixed(1);
    if (statsEl) statsEl.innerHTML =
      '<div><dt>覆盖期数</dt><dd>' + SAll.n + '<small>期</small></dd></div>' +
      '<div><dt>时间跨度</dt><dd>' + years + '<small>年</small></dd></div>' +
      '<div><dt>最新开奖</dt><dd class="fs15">' + esc(last[1]) + '</dd></div>' +
      '<div><dt>数据更新</dt><dd class="fs14">' + esc(dataUpdateLabel()) + '</dd></div>' +
      '<div><dt>数据源</dt><dd class="fs14">' + esc(currentSourceLabel()) + '</dd></div>';
    var next = Shared.nextDrawInfo();
    startCountdown(next);
  }

  function buildLatest() {
    var latestCtx = Shared.buildLatestContext(state.rows, state.meta);
    var last = latestCtx ? latestCtx.latest : SAll.lastDraw;
    $('heroSub').textContent = '覆盖第 ' + SAll.firstDraw[0] + ' 期至第 ' + last[0] + ' 期，共 ' + SAll.n +
      ' 期开奖。频率、遗漏、回补、共现与回测全部在浏览器本地计算，数据来源可追溯。' + (dataUpdateLabel() !== '—' ? '　·　数据更新 ' + dataUpdateLabel() + '。' : '');
    var fb = last[2].map(function (n) { return ball(n, 'f', false, numStatTitle('f', n)); }).join('');
    var bb = last[3].map(function (n) { return ball(n, 'b', false, numStatTitle('b', n)); }).join('');
    $('latestDraw').innerHTML =
      '<span class="info">第 ' + esc(last[0]) + ' 期 · ' + esc(last[1]) + '（' + Shared.weekdayName(last[1]) + '）</span>' + fb +
      '<span class="sep-bar">|</span>' + bb +
      '<button class="btn btn-ghost btn-sm act" id="btnCopyLatest" title="复制最新一期开奖号码">📋 复制</button>';
    $('btnCopyLatest').addEventListener('click', function () {
      copyText('第 ' + last[0] + ' 期（' + last[1] + '）：' + FL + ' ' + last[2].map(pad2).join(' ') + ' ' + BL + ' ' + last[3].map(pad2).join(' '), '已复制最新开奖号码');
    });

    var pool = latestCtx ? latestCtx.afterPool : (Number(last[4]) || 0);
    var sales = latestCtx ? latestCtx.sales : (Number(last[5]) || 0);
    var nextUpgraded = latestCtx ? latestCtx.nextUpgraded : (pool >= EIGHT_YI);
    var next = Shared.nextDrawInfo();
    var nextIssue = latestCtx ? latestCtx.nextIssue : String(Number(last[0]) + 1);
    $('latestExtra').innerHTML =
      (HAS_UPGRADE
        ? '<div class="lex' + (nextUpgraded ? ' up' : '') + '"><div class="k">💰 本期开奖后奖池</div><div class="v' + (nextUpgraded ? ' big' : '') + '">' +
          (pool ? fmtYi(pool) : '—') + '</div><div class="s">' + (pool ? ('= 第 ' + nextIssue + ' 期开奖前奖池；' + (nextUpgraded ? '≥8亿，下一期固定奖按升级档' : '&lt;8亿，下一期固定奖按基本档')) : '暂无奖池数据') + '</div></div>'
        : '<div class="lex"><div class="k">💰 本期开奖后奖池</div><div class="v big">' +
          (pool ? fmtYi(pool) : '—') + '</div><div class="s">' + (pool ? ('= 第 ' + nextIssue + ' 期开奖前奖池') : '早期数据未公布奖池') + '</div></div>') +
      '<div class="lex"><div class="k">本期销量</div><div class="v">' + (sales ? fmtYi(sales) : '—') + '</div><div class="s">' + (sales ? fmtNum(sales) + ' 元' : '早期数据未公布销量') + '</div></div>' +
      '<div class="lex warm"><div class="k">下一期预计</div><div class="v">第 ' + nextIssue + ' 期</div><div class="s">' + (next ? next.label : '') + ' ' + DRAW_TIME + ' 开奖</div></div>' +
      '<div class="lex warm"><div class="k">⏳ 距下次开奖</div><div class="v countdown" id="countdown">计算中…</div><div class="s" id="countdownSub"></div></div>';
    startCountdown(next);
    $('latestAnnounce').innerHTML = buildAnnounceHTML(last, true);
    checkStale();
  }

  // 数据过期检测：最新一期早于「最近一个已到点的开奖日」时提示更新
  function checkStale() {
    var el = $('staleNote');
    var last = SAll.lastDraw;
    var prev = Shared.prevDrawInfo();
    if (!prev) { el.hidden = true; return; }
    var lastTime = new Date(String(last[1]).replace(/-/g, '/') + ' ' + DRAW_TIME + ':00');
    if (lastTime.getTime() < prev.time.getTime()) {
      el.hidden = false;
      el.innerHTML = '⚠️ <b>数据可能不是最新</b>：当前最新一期为 <b>第 ' + esc(last[0]) + ' 期（' + esc(last[1]) + '）</b>，' +
        '而最近一次开奖时间为 <b>' + Shared.fmtDate(prev.time) + '</b>。' + cfg.staleHint;
    } else {
      el.hidden = true;
    }
  }

  // ---------- 奖池与销量 ----------
  function buildPoolTrend() {
    var pools = state.rows.slice(0, S.n).map(function (d) { return Number(d[4]) || 0; });
    var valid = pools.filter(function (v) { return v > 0; });
    var max = valid.length ? Math.max.apply(null, valid) : 0;
    var min = valid.length ? Math.min.apply(null, valid) : 0;
    var avg = valid.length ? valid.reduce(function (a, c) { return a + c; }, 0) / valid.length : 0;
    var over8 = HAS_UPGRADE ? valid.filter(function (v) { return v >= EIGHT_YI; }).length : 0;
    var latestCtx = Shared.buildLatestContext(state.rows, state.meta);
    var cur = latestCtx ? latestCtx.afterPool : (pools[0] || 0);
    var salesVals = state.rows.slice(0, S.n).map(function (d) { return Number(d[5]) || 0; }).filter(function (v) { return v > 0; });
    $('poolCards').innerHTML = [
      HAS_UPGRADE
        ? { k: '当前奖池（最新一期开奖后）', v: cur ? fmtYi(cur) : '—', s: cur && latestCtx ? '第 ' + latestCtx.nextIssue + ' 期开奖前奖池' : '暂无奖池数据', cls: cur >= EIGHT_YI ? 'big' : '' }
        : { k: '当前奖池（最新一期开奖后）', v: cur ? fmtYi(cur) : '—', s: cur && latestCtx ? '第 ' + latestCtx.nextIssue + ' 期开奖前奖池' : '暂无奖池数据', cls: 'big' },
      { k: '范围内最高奖池', v: fmtYi(max), s: '最低 ' + fmtYi(min) + '，平均 ' + fmtYi(avg), cls: 'big' },
      HAS_UPGRADE
        ? { k: '奖池 ≥ 8亿 的期数', v: over8 + ' 期', s: valid.length ? '占 ' + pct(over8 / valid.length) + '（范围内）' : '—', cls: 'good' }
        : { k: '奖池覆盖期数', v: valid.length + ' 期', s: '仅最近 500 期含奖池明细' },
      { k: '平均单期销量', v: salesVals.length ? fmtYi(salesVals.reduce(function (a, c) { return a + c; }, 0) / salesVals.length) : '—', s: '共 ' + salesVals.length + ' 期有销量数据' }
    ].map(function (c) {
      return '<div class="card"><div class="k">' + c.k + '</div><div class="v ' + (c.cls || '') + '">' + c.v + '</div><div class="s">' + c.s + '</div></div>';
    }).join('');

    var chrono = S.chrono;
    var labels = chrono.map(function (d) { return d[0]; });
    var poolData = chrono.map(function (d) { return (Number(d[4]) || 0) / 1e8; });
    var salesData = chrono.map(function (d) { return (Number(d[5]) || 0) / 1e8; });

    Charts.register($('chartPool'), function () {
      var poolOpts = {
        series: [{ data: poolData, color: '#2f6fd6', width: 1.4, name: '奖池 ', tipFmt: function (v) { return v.toFixed(2) + ' 亿'; } }],
        xLabels: labels,
        yMin: 0,
        yFmt: function (v) { return v.toFixed(0) + '亿'; }
      };
      if (HAS_UPGRADE) poolOpts.hLines = [{ v: 8, color: '#c0392b', label: '8亿升级线' }];
      Charts.line($('chartPool'), poolOpts);
    });

    // 奖池档位分布（每 1 亿一档）
    var hist = {}, i;
    valid.forEach(function (v) { var b = Math.floor(v / 1e8); hist[b] = (hist[b] || 0) + 1; });
    var hl = [], hv = [];
    for (i = 0; i <= Math.max.apply(null, [0].concat(Object.keys(hist).map(Number))); i++) { hl.push(i + '亿'); hv.push(hist[i] || 0); }
    Charts.register($('chartPoolHist'), function () {
      Charts.bar($('chartPoolHist'), {
        labels: hl, values: hv, valueTop: true,
        colors: function (idx) { return idx >= 8 ? '#c22a2a' : '#e98a8a'; },
        tipFmt: function (v) { return v + ' 期'; }
      });
    });

    Charts.register($('chartSales'), function () {
      Charts.line($('chartSales'), {
        series: [{ data: salesData, color: '#e9a23b', width: 1.4, name: '销量 ', tipFmt: function (v) { return v.toFixed(2) + ' 亿'; } }],
        xLabels: labels,
        yMin: 0,
        yFmt: function (v) { return v.toFixed(0) + '亿'; }
      });
    });
  }

  // ---------- 号码走势图 ----------
  function buildTrendGrids() {
    var R = Math.min(trendRange, S.raw.length);
    var rows = S.raw.slice(0, R);
    $('trendFront').innerHTML = trendGridHTML(rows, 'f', FRONT_MAX);
    $('trendBack').innerHTML = trendGridHTML(rows, 'b', BACK_MAX);
  }

  // 每期每号码的「当时遗漏」：从当前行往回数，未开出时显示已遗漏期数
  function trendGridHTML(rows, zone, maxNum) {
    var colTpl = '56px repeat(' + maxNum + ', 24px)';
    var h = '<div class="trend-head" style="grid-template-columns:' + colTpl + ';"><span class="tissue">期号</span>';
    for (var n = 1; n <= maxNum; n++) h += '<span class="tcell">' + pad2(n) + '</span>';
    h += '</div>';
    // 遗漏计数：对每个号码记录它最近一次出现的行索引（-1 表示尚未出现）
    var lastSeen = new Array(maxNum + 1).fill(-1);
    var body = '';
    rows.forEach(function (d, rowIdx) {
      var nums = d[zone === 'f' ? 2 : 3];
      var isSel = selNum && selNum.zone === zone;
      var cell = '', ptr = 0;
      for (var n2 = 1; n2 <= maxNum; n2++) {
        if (ptr < nums.length && nums[ptr] === n2) {
          var hit = isSel && selNum.num === n2;
          cell += '<div class="tcell ' + zone + (hit ? ' sel-' + zone : '') + '" data-zone="' + zone + '" data-num="' + n2 + '" ' +
            'title="' + esc(d[0] + ' 期 · 号码 ' + pad2(n2) + '：' + numStatTitle(zone, n2)) + '"><span class="tb ' + zone + '">' + pad2(n2) + '</span></div>';
          lastSeen[n2] = rowIdx;
          ptr++;
        } else if (trendShowOmit) {
          var omit = lastSeen[n2] < 0 ? rowIdx + 1 : rowIdx - lastSeen[n2];
          cell += '<div class="tcell empty' + (omit >= 10 ? ' omit-hot' : '') + '"><span class="omit">' + omit + '</span></div>';
        } else {
          cell += '<div class="tcell empty"></div>';
        }
      }
      body += '<div class="trend-row" style="grid-template-columns:' + colTpl + ';"><span class="tissue">' + esc(d[0]) + '</span>' + cell + '</div>';
    });
    return h + body;
  }

  function onTrendClick(ev) {
    var b = ev.target.closest('.tcell[data-num]');
    if (!b) return;
    selNum = { zone: b.dataset.zone, num: +b.dataset.num };
    buildTrendGrids();
    buildMatrix();
    renderTrendDetail();
  }

  // ---------- 图表绘制 ----------
  function buildFreq() {
    renderFreqEarlyNote();
    var hotFrontSet = {};
    S.frontFreqList.slice(0, 3).forEach(function (x) { hotFrontSet[x.num] = true; });
    var fl = [], fv = [], i;
    for (i = 1; i <= FRONT_MAX; i++) { fl.push(pad2(i)); fv.push(S.frontFreq[i]); }
    Charts.register($('chartFrontFreq'), function () {
      Charts.bar($('chartFrontFreq'), {
        labels: fl, values: fv, valueTop: true, tipFmt: function (v) { return v + ' 次（' + (v / S.n * 100).toFixed(2) + '%）'; },
        colors: function (idx) { return hotFrontSet[idx + 1] ? '#c22a2a' : '#e98a8a'; }
      });
    });
    var bl = [], bv = [];
    for (i = 1; i <= BACK_MAX; i++) { bl.push(pad2(i)); bv.push(S.backFreq[i]); }
    Charts.register($('chartBackFreq'), function () {
      Charts.bar($('chartBackFreq'), {
        labels: bl, values: bv, valueTop: true, tipFmt: function (v) { return v + ' 次（' + (v / S.n * 100).toFixed(2) + '%）'; },
        colors: function (idx) { return idx < 3 ? '#1f56b0' : '#6f9ce0'; }
      });
    });

    function testLine(label, t) {
      var verdict = t.pValue < 0.05 ? '与均匀随机模型存在统计偏离' : '未见明显偏离';
      return '<div class="stat-test-item"><div class="k">' + esc(label) + '</div>' +
        '<div class="v">χ²=' + esc(t.statistic) + '，df=' + esc(t.df) + '，p=' + esc(pValueText(t.pValue)) + '</div>' +
        '<div class="s">' + esc(verdict) + '；仅描述历史样本，不代表下期更容易出现</div></div>';
    }
    $('freqTest').innerHTML =
      '<div class="stat-test-box"><h3>均匀性检验（对照理论随机抽取）</h3>' +
      '<div class="stat-test-grid">' + testLine(FL, S.freqTest.front) + testLine(BL, S.freqTest.back) + '</div>' +
      '<p class="rules-note">号码级比较已使用 Bonferroni 多重检验校正；显著性只说明历史分布偏离，不能作为选号或中奖承诺。</p></div>';

    function rankList(arr, zone) {
      return '<ul class="rank-list">' + arr.map(function (x, i) {
        var badge = x.significant ? '<span class="badge warn">校正偏离</span>' : '';
        return '<li><span class="rk">' + (i + 1) + '</span>' + ball(x.num, zone, true) +
          '<span class="fw6">' + pad2(x.num) + '</span><span class="cnt">' + x.count + ' 次 / ' + pct(x.rate) + '（95% CI ' + pct(x.ciLow) + '–' + pct(x.ciHigh) + '）</span>' + badge + '</li>';
      }).join('') + '</ul>';
    }
    $('frontHotList').innerHTML = rankList(S.frontFreqList.slice(0, 10), 'f');
    $('frontColdList').innerHTML = rankList(S.frontFreqList.slice(-10).reverse(), 'f');
  }

  // 手机窄屏下把最常看的「当前遗漏 / 回补压力 / 状态」挪到号码右侧，免去横向滑动找列；
  // 排序键绑定在表头 data-k 上，与列的顺序无关。
  function isNarrowViewport() {
    try {
      if (typeof window.matchMedia === 'function') return window.matchMedia('(max-width: 640px)').matches;
    } catch (e) { /* 忽略：退回到 innerWidth */ }
    return typeof window.innerWidth === 'number' && window.innerWidth <= 640;
  }

  function buildOmitTables() {
    var OMIT_COLS = [
      { k: 'num', label: '号码', sortable: true },
      { k: 'count', label: '出现次数', sortable: true },
      { k: 'freq', label: '频率', sortable: true },
      { k: 'avgOmit', label: '平均遗漏', sortable: true },
      { k: 'maxOmit', label: '最大遗漏', sortable: true },
      { k: 'omitStd', label: '遗漏标准差', sortable: true },
      { k: 'curOmit', label: '当前遗漏', sortable: true },
      { k: 'pressure', label: '回补压力', sortable: true },
      { k: 'status', label: '状态', sortable: false }
    ];
    var NARROW_ORDER = ['num', 'curOmit', 'pressure', 'status', 'count', 'freq', 'avgOmit', 'maxOmit', 'omitStd'];
    function omitTable(elId, list, zone, st) {
      var key = st.key, asc = st.asc;
      var cols = OMIT_COLS;
      if (isNarrowViewport()) {
        cols = NARROW_ORDER.map(function (k) {
          for (var i = 0; i < OMIT_COLS.length; i++) if (OMIT_COLS[i].k === k) return OMIT_COLS[i];
          return null;
        }).filter(Boolean);
      }
      var rows = list.slice().sort(function (a, b) {
        var va = a[key], vb = b[key];
        return asc ? va - vb : vb - va;
      });
      function tdOf(r, k) {
        if (k === 'num') return '<td>' + ball(r.num, zone, true) + '</td>';
        if (k === 'count') return '<td>' + r.count + '</td>';
        if (k === 'freq') return '<td>' + r.freq + '%</td>';
        if (k === 'avgOmit') return '<td>' + r.avgOmit + '</td>';
        if (k === 'maxOmit') return '<td>' + r.maxOmit + '</td>';
        if (k === 'omitStd') return '<td>' + r.omitStd + '</td>';
        if (k === 'curOmit') return '<td><b>' + r.curOmit + '</b></td>';
        if (k === 'pressure') return '<td>' + r.pressure + '</td>';
        if (k === 'status') {
          var badge = r.curOmit === 0 ? '<span class="badge good">最新开出</span>'
            : r.pressure >= 2 ? '<span class="badge cold">偏冷</span>'
            : r.pressure <= 0.6 ? '<span class="badge hot">活跃</span>'
            : '<span class="badge norm">正常</span>';
          return '<td>' + badge + '</td>';
        }
        return '<td>—</td>';
      }
      var head = '<thead><tr>' + cols.map(function (c) {
        if (!c.sortable) return '<th>' + c.label + '</th>';
        return '<th data-k="' + c.k + '">' + c.label + (c.k === key ? (asc ? ' ▲' : ' ▼') : '') + '</th>';
      }).join('') + '</tr></thead>';
      var body = '<tbody>' + rows.map(function (r) {
        return '<tr>' + cols.map(function (c) { return tdOf(r, c.k); }).join('') + '</tr>';
      }).join('') + '</tbody>';
      $(elId).innerHTML = head + body;
    }
    omitTable('omitFrontTable', S.frontOmit, 'f', omitSort.front);
    omitTable('omitBackTable', S.backOmit, 'b', omitSort.back);

    // 超均回补榜：回补压力 ≥1 且当前遗漏 >0 的号码，按压力取 TOP5
    function reboundList(list, zone, label) {
      var arr = list.slice().filter(function (r) { return r.pressure >= 1 && r.curOmit > 0; })
        .sort(function (a, b) { return b.pressure - a.pressure || a.num - b.num; }).slice(0, 5);
      if (!arr.length) return '';
      return '<span class="pr-label">' + label + '</span>' + arr.map(function (r) {
        return ball(r.num, zone, true) + '<span class="reb-cnt">' + r.pressure.toFixed(1) + '×</span>';
      }).join('') + '<span class="dim fs12">（压力倍数）</span>';
    }
    var rbF = reboundList(S.frontOmit, 'f', FL + '超均回补 TOP5：');
    var rbB = reboundList(S.backOmit, 'b', BL + '超均回补 TOP5：');
    $('omitRebound').innerHTML = (rbF || rbB)
      ? '<div class="rebound-row">' + rbF + (rbF && rbB ? '<span class="reb-sep"></span>' : '') + rbB + '</div>'
      : '';
  }

  function buildSum() {
    var labels = S.chrono.map(function (d) { return d[0]; });
    Charts.register($('chartSum'), function () {
      Charts.line($('chartSum'), {
        series: [
          { data: S.sums, color: '#e23a3a', width: 1.1, name: '和值 ', tipFmt: function (v) { return v; } },
          { data: S.sumMA20, color: '#f39c12', width: 1.5, name: 'MA20 ', tipFmt: function (v) { return v; } },
          { data: S.sumMA50, color: '#2f6fd6', width: 1.5, dash: [5, 4], name: 'MA50 ', tipFmt: function (v) { return v; } }
        ],
        xLabels: labels
      });
    });

    // 和值档位分布（5 点一档）
    var hist = S.sumHist, min = Math.floor(S.sumStats.min / 5) * 5, max = Math.ceil(S.sumStats.max / 5) * 5;
    var hl = [], hv = [], i, b, peak = 0;
    for (b = min; b < max; b += 5) {
      var c = 0;
      for (i = b; i < b + 5; i++) c += hist[i] || 0;
      hl.push(b + '-' + (b + 4)); hv.push(c);
      if (c > peak) peak = c;
    }
    Charts.register($('chartSumHist'), function () {
      Charts.bar($('chartSumHist'), {
        labels: hl, values: hv, valueTop: true,
        colors: function (idx, v) { return v >= peak * 0.5 ? '#e25b5b' : '#f0b6b6'; },
        tipFmt: function (v) { return v + ' 期（' + (v / S.n * 100).toFixed(2) + '%）'; }
      });
    });

    // 和值区间：实际 vs 理论（组合数学精确概率）
    var th = Core.sumTheoretical();
    var bands = Core.SUM_BANDS, rowsHtml = '';
    bands.forEach(function (band, idx) {
      var obs = 0;
      for (i = band[0]; i <= band[1]; i++) obs += hist[i] || 0;
      var obsRate = obs / S.n, thRate = th.bandProbs[idx];
      var diff = obsRate - thRate;
      var badge = Math.abs(diff) < 0.02 ? '<span class="badge norm">接近理论</span>'
        : diff > 0 ? '<span class="badge hot">高于理论</span>' : '<span class="badge cold">低于理论</span>';
      rowsHtml += '<li><span class="rk">' + (idx + 1) + '</span><span class="fw6">' + band[0] + '–' + band[1] + '</span>' +
        '<span class="cnt">实际 ' + pct(obsRate) + ' / 理论 ' + pct(thRate) + '　' + badge + '</span></li>';
    });
    $('sumZoneList').innerHTML = '<ul class="rank-list">' + rowsHtml + '</ul>' +
      '<p class="rules-note">理论概率由「' + FRONT_MAX + ' 选 ' + FRONT_PICK + '」的全部 ' + th.total.toLocaleString('zh-CN') + ' 种组合精确计算。</p>';
  }

  function buildDist() {
    function distChart(elId, dist, prefix, colors) {
      var labs = [], vals = [];
      for (var k = 0; k <= FRONT_PICK; k++) { labs.push(k + prefix); vals.push(dist[k] || 0); }
      Charts.register($(elId), function () {
        Charts.bar($(elId), {
          labels: labs, values: vals, valueTop: true,
          colors: function (idx) { return colors[idx]; },
          tipFmt: function (v) { return v + ' 期（' + (v / S.n * 100).toFixed(2) + '%）'; }
        });
      });
    }
    distChart('chartOdd', S.oddDist, '奇', ['#dbe6f7', '#b9cff0', '#8fb1e5', '#5f8fd8', '#2f6fd6', '#1f56b0']);
    distChart('chartBig', S.bigDist, '大', ['#fbe3e3', '#f8c9c9', '#f0a3a3', '#e57474', '#d84343', '#c22a2a']);

    var zt = S.zoneTotal;
    Charts.register($('chartZone'), function () {
      Charts.bar($('chartZone'), {
        labels: ['一区 01-' + pad2(ZONE1_END), '二区 ' + pad2(ZONE1_END + 1) + '-' + pad2(ZONE2_END), '三区 ' + pad2(ZONE2_END + 1) + '-' + pad2(FRONT_MAX)],
        values: [zt[0] / S.n, zt[1] / S.n, zt[2] / S.n],
        yFmt: function (v) { return v.toFixed(1); },
        tipFmt: function (v) { return v.toFixed(2) + ' 个/期'; },
        valueTop: true, valueFmt: function (v) { return v.toFixed(2); },
        colors: ['#2f6fd6', '#e23a3a', '#e9a23b']
      });
    });

    var zp = Object.keys(S.zonePatternFreq).map(function (k) { return { k: k, c: S.zonePatternFreq[k] }; })
      .sort(function (a, b) { return b.c - a.c; }).slice(0, 8);
    $('zonePatternList').innerHTML = '<ul class="rank-list">' + zp.map(function (x, i) {
      return '<li><span class="rk">' + (i + 1) + '</span><span class="fw6">' + esc(String(x.k)) + '</span>' +
        '<span class="cnt">' + x.c + ' 期 / ' + pct(x.c / S.n) + '</span></li>';
    }).join('') + '</ul>';
  }

  // ---------- 跨度与龙头凤尾 ----------
  function buildSpan() {
    var st = S.spanStats;
    $('spanStats').innerHTML = [
      { k: '平均跨度', v: st.avg, cls: '' },
      { k: '跨度中位数', v: st.median, cls: '' },
      { k: '跨度范围', v: st.min + ' ~ ' + st.max, cls: '' },
      { k: '跨度标准差', v: st.std, cls: '' },
      { k: '最常见龙头', v: S.headTop.length ? pad2(S.headTop[0].num) : '—', cls: 'big' },
      { k: '最常见凤尾', v: S.tailTop.length ? pad2(S.tailTop[0].num) : '—', cls: 'big' }
    ].map(function (c) {
      return '<div class="mini-stat"><div class="k">' + c.k + '</div><div class="v ' + c.cls + '">' + c.v + '</div></div>';
    }).join('');

    var hl = [], hv = [], i;
    var hMax = Math.max.apply(null, [0].concat(Object.keys(S.spanHist).map(Number)));
    for (i = 0; i <= hMax; i++) { hl.push(i); hv.push(S.spanHist[i] || 0); }
    Charts.register($('chartSpanHist'), function () {
      Charts.bar($('chartSpanHist'), {
        labels: hl, values: hv, valueTop: hv.length <= 40, maxBarWidth: 14,
        colors: function (idx, v) { return v >= Math.max.apply(null, hv) * 0.6 ? '#c22a2a' : '#e98a8a'; },
        tipFmt: function (v) { return v + ' 期（' + (v / S.n * 100).toFixed(2) + '%）'; }
      });
    });

    Charts.register($('chartSpanTrend'), function () {
      Charts.line($('chartSpanTrend'), {
        series: [
          { data: S.spans, color: '#e23a3a', width: 1.1, name: '跨度 ', tipFmt: function (v) { return v; } },
          { data: Core.movingAvg(S.spans, 20), color: '#2f6fd6', width: 1.6, name: 'MA20 ', tipFmt: function (v) { return v; } }
        ],
        xLabels: S.chrono.map(function (d) { return d[0]; })
      });
    });

    function rankList(arr, zone) {
      return '<ul class="rank-list">' + arr.slice(0, 10).map(function (x, i) {
        return '<li><span class="rk">' + (i + 1) + '</span>' + ball(x.num, zone, true) +
          '<span class="fw6">' + pad2(x.num) + '</span><span class="cnt">' + x.count + ' 期 / ' + pct(x.count / S.n) + '</span></li>';
      }).join('') + '</ul>';
    }
    $('headList').innerHTML = rankList(S.headTop, 'f');
    $('tailList').innerHTML = rankList(S.tailTop, 'f');
  }

  // ---------- 重号 / 邻号 / 同尾 ----------
  function buildRepeat() {
    var rep = S.repeat, nb = S.neighbor, tg = S.tailGroup;
    $('repeatStats').innerHTML = [
      { k: '平均每期重号', v: rep.avg, cls: 'big' },
      { k: '出现重号的期数占比', v: (100 - rep.zeroRate).toFixed(1) + '%', cls: '' },
      { k: '平均每期邻号', v: nb.avg, cls: '' },
      { k: '平均每期同尾号', v: tg.avg, cls: '' },
      { k: '重号最大个数', v: rep.max + ' 个', cls: '' },
      { k: '邻号最大个数', v: nb.max + ' 个', cls: '' }
    ].map(function (c) {
      return '<div class="mini-stat"><div class="k">' + c.k + '</div><div class="v ' + c.cls + '">' + c.v + '</div></div>';
    }).join('');

    function distChart(elId, summary, color) {
      var labs = summary.rows.map(function (r) { return r.k + ' 个'; });
      var vals = summary.rows.map(function (r) { return r.count; });
      Charts.register($(elId), function () {
        Charts.bar($(elId), {
          labels: labs, values: vals, valueTop: true, colors: color,
          tipFmt: function (v, i) { return v + ' 期（' + pct(v / Math.max(S.n - 1, 1)) + '）'; }
        });
      });
    }
    distChart('chartRepeatDist', rep, ['#f4c7c7', '#ef9a9a', '#e57474', '#d84343', '#c22a2a', '#a81f1f']);
    distChart('chartNeighborDist', nb, ['#cfdcf5', '#a8c2ec', '#7fa4e0', '#5b8ad6', '#2f6fd6', '#1f56b0']);
    distChart('chartTailGroup', tg, ['#f3e2c7', '#e9c893', '#dca75f', '#c98a3a', '#a86f22']);

    // 最近 20 期明细（与当前统计范围取交集，避免范围小于 20 期时错位）
    var recent = state.rows.slice(0, Math.min(20, S.n));
    var rowsHtml = '<div class="table-wrap"><table><thead><tr><th>期号</th><th>重号</th><th>邻号</th><th>' + FL + '</th></tr></thead><tbody>';
    for (var i = 0; i < recent.length; i++) {
      var cur = recent[i], next = recent[i + 1];
      var r = S.repeatSeries[S.n - 1 - i], n2 = S.neighborSeries[S.n - 1 - i];
      var repNums = [], nbNums = [];
      if (next) {
        for (var j = 0; j < cur[2].length; j++) {
          if (next[2].indexOf(cur[2][j]) >= 0) repNums.push(cur[2][j]);
          else if (next[2].some(function (x) { return Math.abs(x - cur[2][j]) === 1; })) nbNums.push(cur[2][j]);
        }
      }
      rowsHtml += '<tr><td>' + cur[0] + '</td><td>' + (r == null ? '—' : r + (repNums.length ? ' ' + repNums.map(pad2).join(' ') : '')) +
        '</td><td>' + (n2 == null ? '—' : n2 + (nbNums.length ? ' ' + nbNums.map(pad2).join(' ') : '')) + '</td><td>' + balls(cur[2], 'f', true) + '</td></tr>';
    }
    $('repeatRecent').innerHTML = rowsHtml + '</tbody></table></div>';
  }

  // ---------- 012 路 / AC 值 / 尾数 ----------
  function buildMod3() {
    var ac = S.acStats;
    $('mod3Stats').innerHTML = [
      { k: 'AC 值平均', v: ac.avg, cls: 'big' },
      { k: 'AC 值范围', v: ac.min + ' ~ ' + ac.max, cls: '' },
      { k: '最常见 012 路', v: S.mod3Top.length ? S.mod3Top[0].key : '—', cls: '' },
      { k: '常见形态占比', v: S.mod3Top.length ? pct(S.mod3Top[0].count / S.n) : '—', cls: '' }
    ].map(function (c) {
      return '<div class="mini-stat"><div class="k">' + c.k + '</div><div class="v ' + c.cls + '">' + c.v + '</div></div>';
    }).join('');

    $('mod3List').innerHTML = '<ul class="rank-list">' + S.mod3Top.map(function (x, i) {
      return '<li><span class="rk">' + (i + 1) + '</span><span class="fw6">' + x.key + '</span>' +
        '<span class="cnt">' + x.count + ' 期 / ' + pct(x.count / S.n) + '</span></li>';
    }).join('') + '</ul>';

    var hl = [], hv = [], i;
    var acMax = Math.max.apply(null, [0].concat(Object.keys(ac.hist).map(Number)));
    for (i = 0; i <= acMax; i++) { hl.push(i); hv.push(ac.hist[i] || 0); }
    Charts.register($('chartAc'), function () {
      Charts.bar($('chartAc'), {
        labels: hl, values: hv, valueTop: true, maxBarWidth: 40,
        colors: function (idx, v) { return v >= Math.max.apply(null, hv) * 0.6 ? '#c22a2a' : '#e98a8a'; },
        tipFmt: function (v) { return v + ' 期（' + pct(v / S.n) + '）'; }
      });
    });

    Charts.register($('chartTailOcc'), function () {
      Charts.bar($('chartTailOcc'), {
        labels: ['尾0', '尾1', '尾2', '尾3', '尾4', '尾5', '尾6', '尾7', '尾8', '尾9'],
        values: S.tailOccFront,
        valueTop: true,
        colors: function (idx, v) { return v >= Math.max.apply(null, S.tailOccFront) * 0.7 ? '#c22a2a' : '#e98a8a'; },
        tipFmt: function (v, i) { return FL + ' ' + v + ' 次 · ' + BL + ' ' + S.tailOccBack[i] + ' 次'; }
      });
    });
  }

  // ---------- 后区专项 ----------
  function buildBackzone() {
    if (!BZ) return;
    var bs = S.backSumStats;
    $(BZ.stats).innerHTML = [
      { k: '后区和值平均', v: bs.avg, cls: '' },
      { k: '后区和值范围', v: bs.min + ' ~ ' + bs.max, cls: '' },
      { k: '后区和值中位数', v: bs.median, cls: '' },
      { k: '后区跨度平均', v: (S.backSpans.reduce(function (a, c) { return a + c; }, 0) / S.n).toFixed(2), cls: '' },
      { k: '后区热号', v: S.backFreqList.slice(0, 3).map(function (x) { return pad2(x.num); }).join(' '), cls: 'big' },
      { k: '后区冷号', v: S.backFreqList.slice(-3).map(function (x) { return pad2(x.num); }).join(' '), cls: 'big' }
    ].map(function (c) {
      return '<div class="mini-stat"><div class="k">' + c.k + '</div><div class="v ' + c.cls + '">' + c.v + '</div></div>';
    }).join('');

    var i, hl = [], hv = [];
    for (i = bs.min; i <= bs.max; i++) { hl.push(i); hv.push(S.backSumHist[i] || 0); }
    Charts.register($(BZ.sumHist), function () {
      Charts.bar($(BZ.sumHist), {
        labels: hl, values: hv, valueTop: hl.length <= 24, maxBarWidth: 22,
        colors: function (idx, v) { return v >= Math.max.apply(null, hv) * 0.6 ? '#c22a2a' : '#e98a8a'; },
        tipFmt: function (v) { return v + ' 期（' + pct(v / S.n) + '）'; }
      });
    });

    var sl = [], sv = [];
    for (i = 1; i <= 11; i++) { sl.push(i); sv.push(S.backSpanHist[i] || 0); }
    Charts.register($(BZ.spanHist), function () {
      Charts.bar($(BZ.spanHist), {
        labels: sl, values: sv, valueTop: true, maxBarWidth: 30,
        colors: function (idx, v) { return v >= Math.max.apply(null, sv) * 0.6 ? '#1f56b0' : '#6f9ce0'; },
        tipFmt: function (v) { return v + ' 期（' + pct(v / S.n) + '）'; }
      });
    });

    var labels = S.chrono.map(function (d) { return d[0]; });
    Charts.register($(BZ.sumTrend), function () {
      Charts.line($(BZ.sumTrend), {
        series: [
          { data: S.backSums, color: '#2f6fd6', width: 1.1, name: '后区和值 ', tipFmt: function (v) { return v; } },
          { data: S.backSumMA20, color: '#e9a23b', width: 1.5, name: 'MA20 ', tipFmt: function (v) { return v; } },
          { data: S.backSumMA50, color: '#2e9e5b', width: 1.5, dash: [5, 4], name: 'MA50 ', tipFmt: function (v) { return v; } }
        ],
        xLabels: labels
      });
    });

    var bl = [], bv = [];
    for (i = 1; i <= BACK_MAX; i++) { bl.push(pad2(i)); bv.push(S.backFreq[i]); }
    Charts.register($(BZ.freq2), function () {
      Charts.bar($(BZ.freq2), {
        labels: bl, values: bv, valueTop: true, maxBarWidth: 30,
        colors: function (idx) { return idx < 3 ? '#1f56b0' : '#6f9ce0'; },
        tipFmt: function (v) { return v + ' 次（' + pct(v / S.n) + '）'; }
      });
    });
  }

  // ---------- 号码矩阵 ----------
  function appearedIn(zone, num, row) {
    var arr = row[zone === 'f' ? 2 : 3];
    return arr.indexOf(num) >= 0;
  }
  function matrixTip(zone, num) {
    var o = (zone === 'f' ? S.frontOmit : S.backOmit)[num - 1];
    return '出现 ' + o.count + ' 次 · 当前遗漏 ' + o.curOmit + ' 期 · 平均遗漏 ' + o.avgOmit + ' 期';
  }
  function buildMatrix() {
    var i, fh = '', bh = '';
    // 颜色深浅按出现次数归一（热号更深）
    var maxF = Math.max.apply(null, S.frontFreq.slice(1)), minF = Math.min.apply(null, S.frontFreq.slice(1));
    for (i = 1; i <= FRONT_MAX; i++) {
      var o = 0.45 + 0.55 * (S.frontFreq[i] - minF) / Math.max(maxF - minF, 1);
      fh += '<button class="gball f' + (selNum && selNum.zone === 'f' && selNum.num === i ? ' sel' : '') +
        '" style="opacity:' + o.toFixed(2) + '" data-zone="f" data-num="' + i + '" title="' + esc(matrixTip('f', i)) + '">' + pad2(i) + '</button>';
    }
    var maxB = Math.max.apply(null, S.backFreq.slice(1)), minB = Math.min.apply(null, S.backFreq.slice(1));
    for (i = 1; i <= BACK_MAX; i++) {
      var o2 = 0.45 + 0.55 * (S.backFreq[i] - minB) / Math.max(maxB - minB, 1);
      bh += '<button class="gball b' + (selNum && selNum.zone === 'b' && selNum.num === i ? ' sel' : '') +
        '" style="opacity:' + o2.toFixed(2) + '" data-zone="b" data-num="' + i + '" title="' + esc(matrixTip('b', i)) + '">' + pad2(i) + '</button>';
    }
    $('frontGrid').innerHTML = fh;
    $('backGrid').innerHTML = bh;
    renderMatrixDetail($('matrixDetail'));
  }

  function renderMatrixDetail(el) {
    if (!el) return;
    if (!selNum) { el.innerHTML = ''; return; }
    var zone = selNum.zone, num = selNum.num;
    var o = (zone === 'f' ? S.frontOmit : S.backOmit)[num - 1];
    var rows = state.rows;   // 最新在前（详情始终基于全量数据，便于看长期规律）
    var lastIssue = null, i;
    for (i = 0; i < rows.length; i++) if (appearedIn(zone, num, rows[i])) { lastIssue = rows[i]; break; }
    var cnt30 = 0, dots = '';
    rows.slice(0, 30).forEach(function (r) {
      if (appearedIn(zone, num, r)) { cnt30++; dots += '<i class="dot on"></i>'; } else dots += '<i class="dot"></i>';
    });
    function stat(k, v) { return '<div class="md-stat"><span>' + k + '</span><b>' + v + '</b></div>'; }
    el.innerHTML =
      '<div class="md-head">' + ball(num, zone) + (cfg.matrixHeadNum ? ' <b>' + pad2(num) + '</b>' : '') + '<span class="md-zone">' + (zone === 'f' ? FL : BL) +
      '（统计范围：' + rangeLabel(state.range, false) + '）</span></div>' +
      '<div class="md-grid">' +
      stat('出现次数', o.count + ' 次') +
      stat('出现频率', o.freq + '%') +
      stat('当前遗漏', '<b class="red-t">' + o.curOmit + '</b> 期') +
      stat('平均遗漏', o.avgOmit + ' 期') +
      stat('最大遗漏', o.maxOmit + ' 期') +
      stat('回补压力', o.pressure) +
      stat('最近开出', lastIssue ? '第 ' + lastIssue[0] + ' 期' : '从未开出') +
      '</div>' +
      '<div class="md-last30"><span>近 30 期出现 <b>' + cnt30 + '</b> 次：</span><span class="dots">' + dots + '</span></div>' +
      '<div class="chart-box mt12"><h3>滑动窗口出现次数（50 / 100 期）</h3>' +
      '<canvas class="rolling-canvas" height="180"></canvas><div class="chart-tip"></div></div>';
    var canvas = el.querySelector('.rolling-canvas');
    var win50 = Core.rollingOccurrence(state.rows, zone, num, 50);
    var win100 = Core.rollingOccurrence(state.rows, zone, num, 100);
    Charts.register(canvas, function () {
      Charts.line(canvas, {
        series: [
          { data: win50.series, color: zone === 'f' ? '#e23a3a' : '#2f6fd6', width: 1.5, name: '近50期 ', tipFmt: function (v) { return v + ' 次'; } },
          { data: win100.series, color: '#e9a23b', width: 1.3, dash: [4, 3], name: '近100期 ', tipFmt: function (v) { return v + ' 次'; } }
        ],
        xLabels: win50.labels,
        yMin: 0
      });
    });
  }

  // ---------- 共现热力图 ----------
  function buildCooccur() {
    var labels = [], i;
    for (i = 1; i <= FRONT_MAX; i++) labels.push(pad2(i));
    $('coExpected').textContent = S.pairExpected;
    Charts.register($('heatCooccur'), function () {
      Charts.heat($('heatCooccur'), {
        rowLabels: labels, colLabels: labels,
        matrix: S.coMatrix, center: S.pairExpected, expected: S.pairExpected, cell: 16
      });
    });
    $('coTopList').innerHTML = '<ul class="rank-list">' + S.coTop.slice(0, 10).map(function (x, idx) {
      var ratio = S.pairExpected ? (x.count / S.pairExpected) : 0;
      var badge = x.significant ? '<span class="badge warn" title="经 Bonferroni 多重比较校正后仍显著偏离期望">显著偏离</span>' : '';
      return '<li class="co-top-row"><span class="rk">' + (idx + 1) + '</span>' + ball(x.a, 'f', true) + ball(x.b, 'f', true) +
        '<span class="fw6 co-pair">' + pad2(x.a) + ' + ' + pad2(x.b) + '</span>' +
        '<span class="co-meta"><span class="cnt">' + x.count + ' 次 · 期望 ' + x.expected + ' · 期望的 ' + ratio.toFixed(2) + ' 倍 · 校正 p=' + pValueText(x.adjustedP) + '</span>' + badge + '</span></li>';
    }).join('') + '</ul>';
  }

  // ---------- 组合 / 连号 ----------
  function buildCombos() {
    function comboList(arr, zone, type) {
      return '<ul class="rank-list">' + arr.slice(0, 15).map(function (x, i) {
        var nums = x.key.split(',').map(Number);
        var text = type === 'back'
          ? ball(nums[0], 'b', true) + ball(nums[1], 'b', true)
          : nums.map(function (n) { return ball(n, 'f', true); }).join('');
        return '<li><span class="rk">' + (i + 1) + '</span>' + text + '<span class="cnt">' + x.count + ' 期出现</span></li>';
      }).join('') + '</ul>';
    }
    $('frontPairs').innerHTML = comboList(S.frontPairTop, 'f', 'front');
    $('frontTriples').innerHTML = comboList(S.frontTripleTop, 'f', 'front');
    if (BZ) $(BZ.pairs).innerHTML = comboList(S.backPairTop, 'b', 'back');

    var c = S.consec;
    var gd = Object.keys(c.groupDist).map(Number).sort(function (a, b) { return a - b; });
    var last20 = S.raw.slice(0, 20);
    var last20Has = last20.filter(function (d) {
      for (var j = 1; j < d[2].length; j++) if (d[2][j] - d[2][j - 1] === 1) return true;
      return false;
    }).length;
    var zk = Object.keys(S.zonePatternFreq).map(function (k) { return { k: k, c: S.zonePatternFreq[k] }; })
      .sort(function (a, b) { return b.c - a.c; })[0];
    $('consecStats').innerHTML =
      '<p>出现连号的期数：<b>' + c.hasCount + '</b> 期，占 ' + pct(c.hasCount / S.n) + '</p>' +
      '<p>平均每期连号组数：<b>' + c.avgGroups + '</b> 组，最长连号 <b>' + c.maxRun + '</b> 连</p>' +
      '<p>连号组数分布：' + gd.map(function (k) { return k + ' 组 ' + c.groupDist[k] + ' 期'; }).join('，') + '</p>' +
      '<p>最近 20 期中有 <b>' + last20Has + '</b> 期含连号</p>' +
      '<p>最常见三区形态：<b>' + zk.k + '</b>（' + zk.c + ' 期，占 ' + pct(zk.c / S.n) + '）</p>';
  }

  // ---------- 奖金与返奖率 ----------
  function buildPrize() {
    var ps = S.prizeStats;
    $('prizeStats').innerHTML = [
      { k: '加权返奖率', v: ps.overallRate ? pct(ps.overallRate) : '—', cls: 'big', s: '全部期次派奖总额 ÷ 销量总额（整体口径，与「期望账」同一算法）' },
      { k: '单期返奖率均值', v: ps.payoutAvg ? pct(ps.payoutAvg) : '—', cls: '', s: '每期返奖率的简单平均，小销量期会放大数值' },
      { k: '返奖率中位数', v: ps.payoutMedian ? pct(ps.payoutMedian) : '—', cls: '', s: '一半期次高于、一半低于此值' },
      { k: '返奖率区间', v: ps.payout.length ? pct(ps.payoutMin) + ' ~ ' + pct(ps.payoutMax) : '—', cls: '', s: '范围内最低 ~ 最高' },
      { k: '一等奖中奖注数合计', v: ps.levels['一等奖'] ? fmtNum(ps.levels['一等奖'].notes) + ' 注' : '—', cls: '' },
      { k: '一等奖单注最高（范围内）', v: ps.jackpot.length ? fmtMoney(Math.max.apply(null, ps.jackpot.map(function (x) { return x.amount; }))) : '—', cls: '' },
      { k: '有公告的期数', v: ps.hasAnnouncement + ' / ' + S.n, cls: '' }
    ].map(function (c) {
      return '<div class="mini-stat"><div class="k">' + c.k + '</div><div class="v ' + c.cls + '">' + c.v + '</div>' +
        (c.s ? '<div class="s">' + c.s + '</div>' : '') + '</div>';
    }).join('');

    // 一等奖单注奖金走势（近 200 期：全量 2900+ 点会挤成一片红噪声，看不出趋势）
    var RECENT = 200;
    var jk = ps.jackpot.slice(0, RECENT).reverse();
    Charts.register($('chartJackpot'), function () {
      Charts.line($('chartJackpot'), {
        series: [{ data: jk.map(function (x) { return x.amount / 10000; }), color: '#c22a2a', width: 1.4, name: '单注 ', tipFmt: function (v) { return v.toFixed(1) + ' 万元'; } }],
        xLabels: jk.map(function (x) { return x.issue; }),
        yFmt: function (v) { return v.toFixed(0) + '万'; },
        yMin: 0
      });
    });

    var po = ps.payout.slice(0, RECENT).reverse();
    Charts.register($('chartPayout'), function () {
      Charts.line($('chartPayout'), {
        series: [{ data: po.map(function (x) { return x.rate * 100; }), color: '#2e9e5b', width: 1.4, name: '返奖率 ', tipFmt: function (v) { return v.toFixed(2) + '%'; } }],
        xLabels: po.map(function (x) { return x.issue; }),
        yFmt: function (v) { return v.toFixed(0) + '%'; },
        yMin: 0,
        hLines: [{ v: 50, color: '#c0392b', label: '50% 参考线' }]
      });
    });

    var html = '<thead><tr><th>奖级</th><th>有中奖期数</th><th>中奖注数合计</th><th>派奖金额合计</th><th>平均单注</th></tr></thead><tbody>';
    ps.levelList.forEach(function (L) {
      var avg = L.notes ? L.money / L.notes : 0;
      html += '<tr><td class="fw6 tl-left">' + esc(L.name) + '</td><td>' + fmtNum(L.draws) + '</td><td>' +
        fmtNum(L.notes) + '</td><td>' + fmtMoney(L.money) + '</td><td>' + (avg ? fmtMoney(avg) : '—') + '</td></tr>';
    });
    html += '<tr class="tt"><td>合计</td><td>—</td><td>—</td><td>' + fmtMoney(ps.totalMoney) + '</td><td>—</td></tr></tbody>';
    $('prizeLevelTable').innerHTML = html;
  }

  // ---------- 模拟选号 ----------
  function pickStrategy(kind) {
    if (kind === 'random') {
      return { f: Shared.sampleUniform(Core.FRONT_POOL, FRONT_PICK), b: Shared.sampleUniform(Core.BACK_POOL, BACK_PICK) };
    }
    if (kind === 'hot') {
      return {
        f: Shared.sampleWeighted(Core.FRONT_POOL, function (n) { return S.frontFreq[n]; }, FRONT_PICK),
        b: Shared.sampleWeighted(Core.BACK_POOL, function (n) { return S.backFreq[n]; }, BACK_PICK)
      };
    }
    if (kind === 'omit') {
      var fw = {}, bw = {};
      S.frontOmit.forEach(function (r) { fw[r.num] = r.curOmit + 1; });
      S.backOmit.forEach(function (r) { bw[r.num] = r.curOmit + 1; });
      return { f: Shared.sampleWeighted(Core.FRONT_POOL, fw, FRONT_PICK), b: Shared.sampleWeighted(Core.BACK_POOL, bw, BACK_PICK) };
    }
    var bal = (GAME.pred && GAME.pred.balance) || { oddMin: Math.floor(FRONT_PICK / 2), oddMax: Math.ceil(FRONT_PICK / 2), bigMin: Math.floor(FRONT_PICK / 2), bigMax: Math.ceil(FRONT_PICK / 2), sumDelta: 20 };
    var tries = 0;
    while (tries++ < 3000) {
      var f = Shared.sampleUniform(Core.FRONT_POOL, FRONT_PICK);
      var odd = f.filter(function (n) { return n % 2 === 1; }).length;
      var big = f.filter(function (n) { return n >= BIG_START; }).length;
      var s = f.reduce(function (a, c) { return a + c; }, 0);
      if (odd >= bal.oddMin && odd <= bal.oddMax && big >= bal.bigMin && big <= bal.bigMax && s >= S.sumStats.avg - bal.sumDelta && s <= S.sumStats.avg + bal.sumDelta) {
        return { f: f, b: Shared.sampleUniform(Core.BACK_POOL, BACK_PICK) };
      }
    }
    return { f: Shared.sampleUniform(Core.FRONT_POOL, FRONT_PICK), b: Shared.sampleUniform(Core.BACK_POOL, BACK_PICK) };
  }

  var PICK_LABELS = { random: '随机', hot: '热号', omit: '遗漏', balance: '均衡' };
  function renderPicks(kind) {
    var notes = [];
    for (var i = 0; i < 5; i++) notes.push(pickStrategy(kind));
    pickCheckExpanded = false;
    classicPicks = { kind: kind, label: PICK_LABELS[kind], notes: notes };
    lastPicks = classicPicks;
    if (pickLab && pickLab.clearResult) pickLab.clearResult();
    var checkBox = document.getElementById('pickCheckResult');
    if (checkBox) checkBox.innerHTML = '';
    $('pickResult').innerHTML = notes.map(function (nt, idx) {
      var s = nt.f.reduce(function (a, c) { return a + c; }, 0);
      var odd = nt.f.filter(function (n) { return n % 2 === 1; }).length;
      var big = nt.f.filter(function (n) { return n >= BIG_START; }).length;
      return '<div class="pick-note"><span class="idx">' + PICK_LABELS[kind] + ' ' + (idx + 1) + '</span>' +
        balls(nt.f, 'f') + '<span class="sep-bar">|</span>' + balls(nt.b, 'b') +
        '<span class="pred-meta">和值' + s + ' · 奇' + odd + '偶' + (FRONT_PICK - odd) + ' · 大' + big + '小' + (FRONT_PICK - big) + ' · 跨度' + (nt.f[nt.f.length - 1] - nt.f[0]) + '</span></div>';
    }).join('');
  }
  function copyText(text, okMsg) {
    function done(ok) { toast(ok ? okMsg : '复制失败，请手动复制', ok); }
    function legacyCopy() {
      var ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { done(document.execCommand('copy')); } catch (e) { done(false); }
      document.body.removeChild(ta);
    }
    if (window.isSecureContext && navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { done(true); }, legacyCopy);
    } else {
      legacyCopy();
    }
  }
  function copyPicks() {
    if (!lastPicks) { toast('请先点击任一策略，或在玩法实验室生成选号', false); return; }
    var lines = lastPicks.notes.map(function (nt, idx) {
      return '第' + (idx + 1) + '注 ' + (lastPicks.label || PICK_LABELS[lastPicks.kind] || '选号') + '：' + nt.f.map(pad2).join(' ') + ' + ' + nt.b.map(pad2).join(' ');
    });
    copyText(lines.join('\n'), '已复制' + (lastPicks.kind === 'lab' ? '实验室' : '经典') + '选号结果');
  }

  // 把当前生成的选号逐注对照「最新一期」开奖判定中奖情况（复用中奖查询的纯计算逻辑）
  var PICK_CHECK_FOLD = 40;
  var pickCheckExpanded = false;
  function pickCheckLatest() {
    if (!lastPicks) { toast('请先点击任一策略，或在玩法实验室生成选号', false); return; }
    var curRows = window[GAME.globals.currentRows];
    if (!Check || !curRows || !curRows.length) { toast('数据尚未加载完成', false); return; }
    var rows = curRows;
    var draw = rows[0], FD = draw[2], BD = draw[3];
    var flag;
    if (HAS_UPGRADE) {
      var prePool = rows.length > 1 ? (Number(rows[1][4]) || 0) : (Number(draw[4]) || 0);
      flag = prePool >= Shared.EIGHT_YI && String(draw[1]) >= Shared.NEW_RULE_DATE;
    } else {
      flag = (draw[6] || []).some(function (p) { return String(p[0]).indexOf('福运奖') >= 0; });
    }
    var totalWin = 0, lines = [];
    lastPicks.notes.forEach(function (nt, idx) {
      var r = Check.countByLevel(nt.f, nt.b, FD, BD, flag);
      var keys = Object.keys(r.stat).map(Number).sort(function (a, b) { return a - b; });
      var money = keys.reduce(function (a, lv) { return a + r.stat[lv].money; }, 0);
      totalWin += money;
      lines.push('<div class="pick-note"><span class="idx">' + (lastPicks.label || PICK_LABELS[lastPicks.kind] || '选号') + ' ' + (idx + 1) + '</span>' +
        balls(nt.f, 'f') + '<span class="sep-bar">|</span>' + balls(nt.b, 'b') +
        '<span class="pred-meta">' + (keys.length ? '中' + keys.map(function (lv) { return Check.levelName(lv); }).join('、') : '未中奖') + (money ? ' · +' + money + ' 元' : '') + '</span></div>');
    });
    var cost = lastPicks.notes.length * GAME.price;
    var diff = totalWin - cost;
    var folded = lines.length > PICK_CHECK_FOLD && !pickCheckExpanded;
    var shown = folded ? lines.slice(0, PICK_CHECK_FOLD) : lines;
    var more = lines.length > PICK_CHECK_FOLD
      ? '<p class="pick-more"><button type="button" class="btn btn-ghost btn-sm" id="btnPickCheckMore">' +
        (folded ? '展开其余 ' + (lines.length - PICK_CHECK_FOLD) + ' 注（共 ' + lines.length + ' 注）' : '收起，只看前 ' + PICK_CHECK_FOLD + ' 注') + '</button></p>'
      : '';
    $('pickCheckResult').innerHTML = '<div class="ck-box ck-box-top">' +
      '<p><b>对照第 ' + esc(draw[0]) + ' 期（' + esc(draw[1]) + '）开奖：</b>' + FD.map(pad2).join(' ') + ' <span class="ck-sep">+</span> ' + BD.map(pad2).join(' ') + '</p>' +
      shown.join('') + more +
      '<p><b>' + lastPicks.notes.length + ' 注固定奖合计：' + totalWin + ' 元</b>（投入 ' + cost + ' 元，' +
      (diff >= 0 ? '<span class="ck-win">净赚 ' + diff + ' 元 🎉</span>' : '<span class="ck-lose">净亏 ' + (-diff) + ' 元</span>') +
      '；一/二等奖为浮动奖金未计入）</p></div>';
    document.getElementById('pick').scrollIntoView({ behavior: 'smooth' });
    toast('已对照最新一期判定 ' + lastPicks.notes.length + ' 注', true);
  }

  // 切换预测方法：同步按钮高亮并重算（回测表格行点击与工具栏按钮共用）
  function selectPredMethod(mm) {
    if (!Core.PRED_METHODS[mm]) return;
    document.querySelectorAll('#predBar button[data-m]').forEach(function (x) {
      x.classList.remove('btn-primary'); x.classList.add('btn-ghost');
    });
    var btn = document.querySelector('#predBar button[data-m="' + mm + '"]');
    if (btn) { btn.classList.remove('btn-ghost'); btn.classList.add('btn-primary'); }
    predMethod = mm;
    buildPrediction();
  }

  // 预测结果下方的「回测参考」行：展示当前方法在最近一次回测中的表现
  function renderBacktestRef() {
    var el = $('predBtRef');
    if (!el) return;
    var btRef = lastBacktest && lastBacktest.byMethod && lastBacktest.byMethod[predMethod];
    if (!btRef) { el.innerHTML = ''; return; }
    var sig = btRef.winZ >= 2 ? '，<b class="ck-win">显著优于随机</b>' : btRef.winZ <= -2 ? '，显著低于随机' : '';
    el.innerHTML = '<p class="hint mt10">📊 回测参考（近 ' + lastBacktest.periods + ' 期 × ' + lastBacktest.trials + ' 注/期，种子 ' + lastBacktest.seed + '）：中奖率 ' + pct(btRef.winRate, 1) +
      '（纯随机基准 ' + pct(lastBacktest.baseline.winRate, 1) + '）' + sig + '；平均固定奖 ' + btRef.avgPrize.toFixed(2) + ' 元/注。点击「📈 历史回测」查看全部方法对比。</p>';
  }

  // ---------- 预测 ----------
  function buildPrediction() {
    var st = Core.buildPredStats(state.rows.slice(0, S.n));
    var sc = Core.scoreFor(predMethod, st);
    predScores = { st: st, sc: sc };
    var m = Core.PRED_METHODS[predMethod];
    $('predDesc').textContent = '当前方法：' + m.name + ' —— ' + m.desc + '（统计样本：' + rangeLabel(state.range, true) + '）';
    $('predTitleF').textContent = FL + ' 01–' + FRONT_MAX + ' ' + m.name + '评分（悬停查看，红柱为 TOP6）';
    $('predTitleB').textContent = BL + ' 01–' + BACK_MAX + ' ' + m.name + '评分（悬停查看，蓝柱为 TOP3）';
    var fTop = Core.topN(sc.sF, FRONT_MAX, 6), bTop = Core.topN(sc.sB, BACK_MAX, 3);
    $('predRecoF').innerHTML = fTop.map(function (x) { return ball(x.num, 'f'); }).join('') +
      ' <span class="pred-score">评分 ' + fTop.map(function (x) { return x.v.toFixed(0); }).join(' / ') + '</span>';
    $('predRecoB').innerHTML = bTop.map(function (x) { return ball(x.num, 'b'); }).join('') +
      ' <span class="pred-score">评分 ' + bTop.map(function (x) { return x.v.toFixed(0); }).join(' / ') + '</span>';

    var tickets = Core.predictMethod(predMethod, st, 5);
    $('predResult').innerHTML = tickets.map(function (nt, idx) {
      var s = nt.f.reduce(function (a, c) { return a + c; }, 0);
      var odd = nt.f.filter(function (n) { return n % 2 === 1; }).length;
      var big = nt.f.filter(function (n) { return n >= BIG_START; }).length;
      return '<div class="pick-note"><span class="idx">' + m.name + ' ' + (idx + 1) + '</span>' +
        balls(nt.f, 'f') + '<span class="sep-bar">|</span>' + balls(nt.b, 'b') +
        '<span class="pred-meta">和值' + s + ' · 奇' + odd + '偶' + (FRONT_PICK - odd) + ' · 大' + big + '小' + (FRONT_PICK - big) + '</span></div>';
    }).join('');
    renderBacktestRef();

    var fl = [], fv = [], bl = [], bv = [], i;
    for (i = 1; i <= FRONT_MAX; i++) { fl.push(pad2(i)); fv.push(+sc.sF[i].toFixed(1)); }
    for (i = 1; i <= BACK_MAX; i++) { bl.push(pad2(i)); bv.push(+sc.sB[i].toFixed(1)); }
    var fTopSet = fTop.map(function (x) { return x.num; }), bTopSet = bTop.map(function (x) { return x.num; });
    Charts.register($('predChartFront'), function () {
      Charts.bar($('predChartFront'), {
        labels: fl, values: fv, valueTop: true,
        tipFmt: function (v) { return v + ' 分'; },
        colors: function (idx) { return fTopSet.indexOf(idx + 1) >= 0 ? '#c22a2a' : '#e98a8a'; }
      });
    });
    Charts.register($('predChartBack'), function () {
      Charts.bar($('predChartBack'), {
        labels: bl, values: bv, valueTop: true,
        tipFmt: function (v) { return v + ' 分'; },
        colors: function (idx) { return bTopSet.indexOf(idx + 1) >= 0 ? '#1f56b0' : '#6f9ce0'; }
      });
    });
  }

  function runBacktest() {
    var btn = $('btnBacktest');
    if (btn.disabled) return;
    btn.disabled = true;
    $('btWrap').hidden = false;
    $('btTable').innerHTML = '<tr><td colspan="7" class="dim-color">回测计算中…</td></tr>';
    var P = parseInt($('btPeriods').value, 10) || 100;
    var T = parseInt($('btTrials').value, 10) || 3;
    $('btSeedLabel').textContent = '当前种子 ' + btSeed;
    setTimeout(function () {
      var t0 = Date.now();
      var res = Core.backtest(state.rows, { periods: P, trials: T, minHistory: 200, seed: btSeed, segments: true });
      lastBacktest = res;
      var byMethod = {};
      res.methods.forEach(function (m) { byMethod[m.method] = m; });
      lastBacktest.byMethod = byMethod;
      renderBacktestRef();
      var base = res.baseline;
      // 最优方法：中奖率最高（并列时取显著性 Z 值更高者）
      var best = null;
      res.methods.forEach(function (m) {
        if (!m.sample) return;
        if (!best || m.winRate > best.winRate || (m.winRate === best.winRate && m.winZ > best.winZ)) best = m;
      });
      // 图表：各方法中奖率（≥最低固定奖）vs 纯随机基准
      var btLabels = [], btVals = [], btColors = [];
      res.methods.forEach(function (m) {
        btLabels.push(m.name + (m === best ? ' 🏆' : ''));
        btVals.push(m.sample ? +(m.winRate * 100).toFixed(2) : 0);
        btColors.push(m === best ? '#c22a2a' : '#2f6fd6');
      });
      btLabels.push('纯随机基准');
      btVals.push(+(base.winRate * 100).toFixed(2));
      btColors.push('#9aa1ad');
      Charts.register($('btChart'), function () {
        Charts.bar($('btChart'), {
          labels: btLabels, values: btVals, valueTop: true,
          colors: function (i) { return btColors[i]; },
          yFmt: function (v) { return v.toFixed(1) + '%'; },
          tipFmt: function (v, i) {
            return btLabels[i] + '：中奖率 ' + v.toFixed(2) + '%' + (i < res.methods.length && res.methods[i].sample
              ? '（样本 ' + res.methods[i].sample + ' 注）' : '（组合数学精确值）');
          }
        });
      });
      // 表格：命中 / 中奖率 / 奖金 / 净回报 / 显著性 + 近半早半分段
      var lowPrizeName = (Check.RULES && Check.RULES.NAME && (Check.RULES.NAME[7] || Check.RULES.NAME[6])) || '';
      var html = '<thead><tr><th>方法</th><th>平均命中/注<br>(前·后)</th><th>' + FL + '≥1命中率</th><th>中奖率<br>(≥' + lowPrizeName + ')</th><th>平均奖金/注</th><th>期望净回报/注</th><th>显著性 (Z)</th></tr></thead><tbody>';
      res.methods.forEach(function (m) {
        if (!m.sample) { html += '<tr><td>' + esc(m.name) + '</td><td colspan="6" class="dim-color">数据不足</td></tr>'; return; }
        var segTxt = (m.segments && m.segments.recent && m.segments.early)
          ? '<span class="dim fs11">近半 ' + pct(m.segments.recent.winRate, 1) + ' / 早半 ' + pct(m.segments.early.winRate, 1) + '</span>'
          : '';
        var winBadge = '<span class="badge ' + (m.winZ >= 2 ? 'good' : m.winZ <= -2 ? 'cold' : 'norm') + '">' + pct(m.winRate, 1) + '</span>';
        var zTxt = m.winZ >= 2 ? '<span class="badge good" title="|Z|≥2 视为统计显著">优于随机 ' + m.winZ.toFixed(1) + '</span>'
          : m.winZ <= -2 ? '<span class="badge cold" title="|Z|≥2 视为统计显著">低于随机 ' + m.winZ.toFixed(1) + '</span>'
          : '<span class="dim">' + (m.winZ >= 0 ? '+' : '') + m.winZ.toFixed(1) + '</span>';
        html += '<tr data-m="' + esc(m.method) + '" title="点击切换预测方法" class="cursor-pointer">' +
          '<td class="fw6">' + (m === best ? '🏆 ' : '') + esc(m.name) + '<br>' + segTxt + '</td>' +
          '<td>' + m.frontAvg.toFixed(3) + ' · ' + m.backAvg.toFixed(3) + '</td>' +
          '<td>' + pct(m.frontHit1, 1) + '</td>' +
          '<td>' + winBadge + '</td>' +
          '<td>' + m.avgPrize.toFixed(2) + ' 元</td>' +
          '<td>' + (m.netExpect >= 0 ? '<span class="ck-win">+' : '') + m.netExpect.toFixed(2) + ' 元' + (m.netExpect >= 0 ? '</span>' : '') + '</td>' +
          '<td>' + zTxt + '</td></tr>';
      });
      html += '<tr class="table-head-row"><td class="fw6">纯随机基准</td><td>' + base.frontAvg.toFixed(3) + ' · ' + base.backAvg.toFixed(3) +
        '</td><td>' + pct(base.frontHit1, 1) + '</td><td>' + pct(base.winRate, 1) + '</td><td>' + base.avgPrize.toFixed(2) + ' 元</td><td>' + base.netExpect.toFixed(2) + ' 元</td><td>—</td></tr>';
      html += '<tr class="tt"><td colspan="7" class="dim tl-left">回测样本：' + res.periods + ' 期 × 每期 ' + res.trials + ' 注 = ' + (res.periods * res.trials) +
        ' 注（固定随机种子 ' + res.seed + '，结果可复现）；每期仅使用该期之前 ≥200 期历史数据；「近半 / 早半」为回测窗口前 / 后半段的中奖率；' + cfg.btFootnote + '样本量有限，小幅偏差属正常波动。点击任意方法行可切换预测方法。</td></tr></tbody>';
      $('btTable').innerHTML = html;
      var h3 = $('btWrap').querySelector('h3');
      if (h3) h3.textContent = '历史回测 · 本次样本 ' + res.periods + ' 期 × ' + res.trials + ' 注/期 = ' + (res.periods * res.trials) + ' 注（固定种子 ' + res.seed + '，可复现；🏆 = 中奖率最高方法）';
      btn.disabled = false;
      toast('回测完成：' + res.periods + ' 期 × ' + res.trials + ' 注（' + (Date.now() - t0) + 'ms）', true);
    }, 30);
  }

  // ---------- 阶段 4：策略实验报告（训练段 / 保留段、多种子、随机对照） ----------
  function expInt(id, dflt) {
    var el = $(id);
    var n = parseInt(el && el.value, 10);
    return isFinite(n) ? n : dflt;
  }

  function expSegmentCell(seg) {
    if (!seg || !seg.sample) return '<span class="dim-color">样本不足</span>';
    return pct(seg.winRate, 1) +
      '<span class="dim fs11"> · CI ' + pct(seg.ci.lo, 1) + '–' + pct(seg.ci.hi, 1) +
      ' · ' + seg.sample + ' 注</span>';
  }

  function expVerdictClass(verdict) {
    if (/反转|不稳定/.test(verdict)) return 'cold';
    if (/优势/.test(verdict)) return 'good';
    if (/未优于/.test(verdict)) return 'norm';
    return 'warn';
  }

  function renderExperiment() {
    var res = lastExperiment;
    if (!res) return;
    var seedLabel = $('expSeedLabel');
    if (seedLabel) seedLabel.textContent = res.available ? '种子 ' + res.seeds.join(' / ') : '';

    if (!res.available) {
      $('expSummary').innerHTML = '<div class="exp-summary"><div class="exp-card"><b>样本不足</b><span>' + esc(res.reason) + '</span></div></div>';
      $('expTable').innerHTML = '<tr><td colspan="8" class="dim-color">当前历史数据不足以运行保留段实验，请减少保留集或等待更多开奖记录。</td></tr>';
      $('expWarning').textContent = '历史样本不足时不要解释为策略失效；本报告只做样本对照，不构成投注建议或中奖预测。';
      return;
    }

    var totalSample = res.methods.reduce(function (sum, m) { return sum + m.sample; }, 0);
    var baseline = res.baseline;
    $('expSummary').innerHTML =
      '<div class="exp-summary">' +
        '<div class="exp-card"><b>历史样本</b><span>' + res.totalRows + ' 期</span></div>' +
        '<div class="exp-card"><b>保留集</b><span>' + res.holdoutPeriods + ' 期 · 样本外检查</span></div>' +
        '<div class="exp-card"><b>训练 / 对照段</b><span>' + res.tuningPeriods + ' 期</span></div>' +
        '<div class="exp-card"><b>重复种子</b><span>' + res.seedCount + ' 组 · 固定可复现</span></div>' +
        '<div class="exp-card"><b>实验注数</b><span>' + totalSample + ' 注</span></div>' +
        '<div class="exp-card"><b>随机基准中奖率</b><span>' + pct(baseline.winRate, 2) + '</span></div>' +
      '</div>';

    var html = '<thead><tr>' +
      '<th>策略 / 角色</th><th>训练段</th><th>保留段</th><th>随机基准</th><th>差值 / 效应量</th><th>校正 p</th><th>稳定性</th><th>结论</th>' +
      '</tr></thead><tbody>';

    res.methods.forEach(function (m) {
      var st = m.stability;
      var stabilityClass = st.state === 'stable' ? 'good' : st.state === 'reversed' ? 'cold' : 'warn';
      var driftTxt = st.drift == null ? '' : ' · 差 ' + pct(st.drift, 1);
      var diffTxt = (m.riskDiff >= 0 ? '+' : '') + pct(m.riskDiff, 2) + ' · h ' + m.effectSize.toFixed(2);
      html += '<tr>' +
        '<td class="fw6" title="' + esc(m.desc || m.role) + '">' + esc(m.name) + '<br><span class="dim fs11">' + esc(m.role) + ' · ' + esc(m.ablationGroup) + '</span></td>' +
        '<td>' + expSegmentCell(m.tuning) + '</td>' +
        '<td>' + expSegmentCell(m.holdout) + '</td>' +
        '<td>' + pct(baseline.winRate, 2) + '</td>' +
        '<td>' + diffTxt + '</td>' +
        '<td>' + m.adjustedP.toFixed(4) + '</td>' +
        '<td><span class="badge ' + stabilityClass + '">' + esc(st.label) + '</span><br><span class="dim fs11">' + esc(m.ablationGroup) + '</span></td>' +
        '<td><span class="badge ' + expVerdictClass(m.verdict) + '">' + esc(m.verdict) + '</span></td>' +
      '</tr>';
    });

    html += '<tr class="table-head-row"><td class="fw6">纯随机基准</td><td>—</td><td>—</td><td>' + pct(baseline.winRate, 2) + '</td>' +
      '<td>基准线 · 期望净回报 ' + baseline.netExpect.toFixed(2) + ' 元/注</td><td>—</td><td>组合数学精确值</td><td>所有策略都应与此基准比较</td></tr>';
    html += '</tbody>';
    $('expTable').innerHTML = html;
    $('expWarning').textContent = res.disclaimer + ' 本页面仅用于历史数据统计、技术学习与个人娱乐研究，不构成投注建议、方案推荐、收益承诺或中奖预测；请理性参与、量力而行。';
  }

  function runExperiment() {
    var btn = $('btnExpRun');
    if (btn.disabled) return;
    btn.disabled = true;
    $('expWrap').hidden = false;
    $('expSummary').innerHTML = '<span class="dim-color">实验计算中…</span>';
    $('expTable').innerHTML = '<tr><td colspan="8" class="dim-color">实验计算中…</td></tr>';
    setTimeout(function () {
      var t0 = Date.now();
      var res = Core.experiment(state.rows, {
        holdoutPeriods: expInt('expHoldout', 20),
        tuningPeriods: expInt('expTuning', 50),
        seedCount: expInt('expSeeds', 3),
        trials: 2,
        minHistory: 200
      });
      lastExperiment = res;
      renderExperiment();
      btn.disabled = false;
      if (res.available) {
        toast('策略实验完成：' + res.methods.length + ' 个策略 · ' + (Date.now() - t0) + 'ms', true);
      } else {
        toast(res.reason || '样本不足，暂不能运行实验', false);
      }
    }, 30);
  }

  // ---------- 开奖记录 ----------
  var recPage = 0, recPageSize = 20, recQuery = '';
  var recOpen = {};
  function renderRecords() {
    var list = state.rows;
    if (recQuery) {
      var q = recQuery.toLowerCase();
      list = state.rows.filter(function (d) { return String(d[0]).indexOf(q) >= 0 || String(d[1]).indexOf(q) >= 0; });
    }
    var total = list.length;
    var pages = recPageSize === 0 ? 1 : Math.max(1, Math.ceil(total / recPageSize));
    if (recPage >= pages) recPage = pages - 1;
    if (recPage < 0) recPage = 0;
    var slice = recPageSize === 0 ? list : list.slice(recPage * recPageSize, (recPage + 1) * recPageSize);
    var html = '<thead><tr><th>期号</th><th>开奖日期</th><th>' + FL + '</th><th>' + BL + '</th><th class="hide-sm">和值</th><th class="hide-sm">跨度</th><th>奖池</th><th class="hide-sm">销量</th><th>公告</th></tr></thead><tbody>';
    slice.forEach(function (d) {
      var pool = Number(d[4]) || 0, sales = Number(d[5]) || 0;
      var hasPrize = (d[6] || []).length > 0;
      var open = recOpen[d[0]];
      var sum = d[2].reduce(function (a, c) { return a + c; }, 0);
      html += '<tr class="' + (open ? 'rec-open cursor-pointer' : 'cursor-pointer') + '" data-issue="' + esc(d[0]) + '" title="点击查看该期开奖公告">' +
        '<td class="rec-issue" title="点击填入中奖查询期号">' + esc(d[0]) + '</td>' +
        '<td class="rec-date dim-color">' + esc(d[1]) + '</td>' +
        '<td class="rec-front">' + balls(d[2], 'f', true) + '</td><td class="rec-back">' + balls(d[3], 'b', true) + '</td>' +
        '<td class="hide-sm">' + sum + '</td><td class="hide-sm">' + (d[2][d[2].length - 1] - d[2][0]) + '</td>' +
        '<td class="rec-pool">' + (pool ? fmtYi(pool) : '—') + '</td>' +
        '<td class="hide-sm">' + (sales ? fmtYi(sales) : '—') + '</td>' +
        '<td class="rec-act">' + (hasPrize ? '<span class="badge good">' + (open ? '收起' : '查看') + '</span>' : '<span class="badge norm">无</span>') + '</td></tr>';
      if (open) html += '<tr class="ann-row"><td colspan="9">' + buildAnnounceHTML(d, false) + '</td></tr>';
    });
    $('recordTable').innerHTML = html + '</tbody>';
    $('pageInfo').textContent =
      '第 ' + (recPage + 1) + ' / ' + pages + ' 页，共 ' + total + ' 期' + (recQuery ? '（搜索“' + recQuery + '”）' : '') +
      (Object.keys(recOpen).length ? '；已展开 ' + Object.keys(recOpen).length + ' 期公告' : '');
    $('btnPrev').disabled = recPage <= 0;
    $('btnNext').disabled = recPage >= pages - 1;
    markScrollableTables();
  }

  // 窄屏下给可横向滚动的表格加提示（仅当确实溢出时才显示）
  function markScrollableTables() {
    document.querySelectorAll('.table-wrap, .trend-scroll').forEach(function (wrap) {
      if (typeof wrap.scrollWidth !== 'number' || typeof wrap.clientWidth !== 'number') return;
      wrap.classList.toggle('scrollable', wrap.scrollWidth > wrap.clientWidth + 8);
    });
  }

  function exportCSV() {
    var rows = state.rows;
    var header = ['期号', '开奖日期', FL, BL, FL + '和值', FL + '跨度', BL + '和值', '奖池(元)', '销量(元)', '一等奖注数', '一等奖单注奖金', '派奖合计(元)', '返奖率'];
    var data = rows.map(function (r) {
      var prizes = r[6] || [];
      var total = 0, j1c = '', j1a = '';
      prizes.forEach(function (p) {
        var c = Number(p[1]) || 0, a = Number(p[2]) || 0;
        total += c * a;
        if (p[0] === '一等奖') { j1c = c; j1a = a; }
      });
      var sales = Number(r[5]) || 0;
      return [r[0], r[1], r[2].map(pad2).join(' '), r[3].map(pad2).join(' '),
        r[2].reduce(function (a, c) { return a + c; }, 0), r[2][r[2].length - 1] - r[2][0], r[3].reduce(function (a, c) { return a + c; }, 0),
        Number(r[4]) || 0, sales, j1c, j1a, total, sales > 0 ? (total / sales * 100).toFixed(2) + '%' : ''];
    });
    var blob = new Blob([Shared.buildCsv(header, data)], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = cfg.csvPrefix + rows[0][0] + '.csv';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 200);
    toast('已导出 ' + rows.length + ' 期数据（含和值 / 跨度 / 返奖率）', true);
  }

  // ---------- 视觉细节：面板序号情绪、滚动进度 ----------
  function decoratePanelHeads() {
    var re;
    try { re = /^([\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{2B00}-\u{2BFF}]+)\s*/u; }
    catch (e) { return; }
    document.querySelectorAll('.panel-head h2').forEach(function (h) {
      var txt = h.textContent || '';
      var m = txt.match(re);
      if (!m || !m[1]) return;
      var span = document.createElement('span');
      span.className = 'ph-emoji';
      span.textContent = m[1];
      h.textContent = txt.slice(m[0].length);
      h.insertBefore(span, h.firstChild);
    });
  }

  function initScrollProgress() {
    var bar = $('scrollProgress');
    if (!bar) return;
    function onScroll() {
      var h = document.documentElement;
      var max = h.scrollHeight - h.clientHeight;
      bar.style.width = max > 0 ? Math.min(100, h.scrollTop / max * 100) + '%' : '0%';
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    onScroll();
  }

  // ---------- 随机性实验室（长期模拟 + 分段数据体检） ----------
  function totalCombos() { return Shared.comb(FRONT_MAX, FRONT_PICK) * Shared.comb(BACK_MAX, BACK_PICK); }
  function fmtInt(n) { return Number(Math.round(n)).toLocaleString('zh-CN'); }
  function fmtSigned(n) { n = Math.round(n); return (n > 0 ? '+' : n < 0 ? '−' : '') + fmtInt(Math.abs(n)); }

  // 前区出现次数 TOP k（只数号码，不做全套统计，用于热号错觉对照）
  function topFrontCounts(rowsArr, k) {
    var freq = {}, i, j;
    for (i = 0; i < rowsArr.length; i++) {
      var f = rowsArr[i][2];
      for (j = 0; j < f.length; j++) freq[f[j]] = (freq[f[j]] || 0) + 1;
    }
    return Object.keys(freq).map(function (key) { return { num: +key, count: freq[key] }; })
      .sort(function (a, b) { return b.count - a.count || a.num - b.num; }).slice(0, k);
  }
  function topListHtml(arr) {
    return arr.map(function (x) { return '<span class="rlab-top-item">' + ball(x.num, 'f', true) + '<b>' + x.count + '</b> 次</span>'; }).join('') || '—';
  }

  // 频率面板的早期数据提示：当前统计范围里若有分布显著异常的区块，提醒热号 / 冷号排名可能被带偏
  function renderFreqEarlyNote() {
    var box = $('freqEarlyNote');
    if (!box) return;
    var blocks = Core.chunkAudit(rangeRows || state.rows, { size: 500 });
    var bad = blocks.filter(function (b) { return b.flag === 'bad'; });
    if (!bad.length) { box.hidden = true; box.innerHTML = ''; return; }
    var audit = GAME.dataAudit;
    var canSwitch = !!(audit && audit.startAfter && !(isAfterRange(state.range) && state.range.slice(6) === audit.startAfter));
    var names = bad.map(function (b) { return b.from + '–' + b.to; }).join('、');
    var years = bad[0].fromDate.slice(0, 4) + '–' + bad[bad.length - 1].toDate.slice(0, 4);
    box.hidden = false;
    box.innerHTML =
      '<div class="early-note-main">⚠️ <b>早期数据提醒：</b>当前统计范围包含 <b>' + bad.length + '</b> 个分布显著异常的早期区块（' + esc(names) + '，' + esc(years) + ' 年）——它们的 ' + FL +
      '出现次数明显偏离随机模型（p&lt;0.001），下面的热号 / 冷号排名会被这批数据带偏。</div>' +
      '<div class="early-note-actions">' +
      (canSwitch ? '<button type="button" class="btn btn-primary btn-sm" id="freqUseClean">改用 ' + esc(audit.startAfter) + ' 之后的数据</button>' : '') +
      '<button type="button" class="btn btn-ghost btn-sm" id="freqGoLab">查看数据体检 →</button>' +
      '</div>';
  }

  // 把统计范围切到「剔除早期异常数据」档（'after:YYYY-MM-DD'），全站统计随之重算
  function useCleanRange() {
    var audit = GAME.dataAudit;
    if (!audit || !audit.startAfter) return;
    var val = 'after:' + audit.startAfter;
    var sel = $('globalRange');
    if (sel) sel.value = val;
    setRange(val);
    toast('已切换统计范围：' + audit.startAfter + ' 之后（剔除早期异常数据）', true);
  }

  function labPeriodText(p) {
    return '连买 ' + fmtInt(p) + ' 期 ≈ ' + (p / DRAWS_PER_YEAR).toFixed(1) + ' 年（每期 1 注 ' + GAME.price + ' 元）';
  }

  function buildLabSim(periods) {
    var sel = $('labPeriods');
    var p = +periods || +labSimPeriods || 1560;
    if (sel) sel.value = String(p);
    labSimPeriods = p;
    var intro = $('labSimIntro');
    if (intro) intro.innerHTML = '每期只买 <b>1 注（' + GAME.price + ' 元）</b>、连续买 <b>' + p + ' 期</b>（约 ' + (p / DRAWS_PER_YEAR).toFixed(1) + ' 年），按' + GAME.name +
      '当前规则的真实奖级与固定奖金额做精确概率模拟——把「坚持买到底会怎样」算成看得见的分布。';
    var dist = Core.payoutDistribution({});
    var mc = Core.monteCarlo({ periods: p, runs: 1000 });
    var lb = $('labPeriodsLabel');
    if (lb) lb.textContent = labPeriodText(p);

    var low = null, lowP = 0;
    dist.outcomes.forEach(function (o) { if (o.pay > 0 && (low == null || o.pay < low)) { low = o.pay; lowP = o.p; } });
    var payRate = mc.meanPay / mc.cost;
    function tile(k, v, s, cls) {
      return '<div class="rlab-stat' + (cls ? ' ' + cls : '') + '"><span class="k">' + k + '</span><b>' + v + '</b><span class="s">' + s + '</span></div>';
    }
    $('labSimStats').innerHTML =
      tile('总投入', fmtNum(mc.cost) + ' 元', p + ' 期 × ' + GAME.price + ' 元') +
      tile('平均拿回（只算固定奖）', fmtNum(Math.round(mc.meanPay)) + ' 元', '返奖率约 ' + pct(payRate, 1) + '（固定奖部分）') +
      tile('中位净收益', fmtSigned(mc.medianNet) + ' 元', '90% 的模拟落在 ' + fmtSigned(mc.p5) + ' ~ ' + fmtSigned(mc.p95) + ' 元', 'neg') +
      tile('回本概率（净收益 ≥ 0）', pct(mc.pProfit, 1), '单期至少中 1 注固定奖 ' + pct(mc.pAnyFixed, 2) + '（约每 ' + Math.round(1 / mc.pAnyFixed) + ' 期一次）', mc.pProfit >= 0.5 ? 'pos' : 'neg');

    var hist = mc.hist, labels = [], values = [], colors = [], i;
    for (i = 0; i < hist.bins; i++) {
      var left = hist.lo + (hist.hi - hist.lo) * i / hist.bins, right = hist.lo + (hist.hi - hist.lo) * (i + 1) / hist.bins;
      var mid = (left + right) / 2;
      labels.push(mid < 0 ? ('−' + Math.round(-mid)) : ('+' + Math.round(mid)));
      values.push(hist.counts[i]);
      colors.push(mid < 0 ? '#e25b5b' : '#2f9e6e');
    }
    var runs = mc.runs;
    Charts.register($('labHist'), function () {
      Charts.bar($('labHist'), {
        labels: labels, values: values, colors: colors,
        tipFmt: function (v, idx) { return v + ' 次（' + (v / runs * 100).toFixed(1) + '%）· 净收益约 ' + labels[idx] + ' 元'; },
        xFmt: function (l) { return '净收益 ' + l + ' 元'; }
      });
    });
    $('labHistTitle').textContent = '连买 ' + p + ' 期后的净收益分布（' + runs + ' 次独立模拟，纵轴为次数；红 = 亏损，绿 = 回本）';
    var oneInFloat = mc.pFloat > 0 ? Math.round(1 / mc.pFloat) : 0;
    $('labSimNote').innerHTML = '📌 说明：单注固定奖分布按当前规则精确枚举（每期至少中 1 注固定奖的概率 ' + pct(mc.pAnyFixed, 2) + '，其中 ' +
      (low ? pct(lowP / mc.pAnyFixed, 1) + ' 是 ' + low + ' 元末等奖' : '绝大多数是小奖') + '；单期固定奖期望仅 ' + dist.expectedFixed.toFixed(2) + ' 元，为投入的 ' + pct(dist.expectedFixed / GAME.price, 1) + '）。' +
      '一、二等奖属浮动奖（合计概率约 1/' + (oneInFloat ? fmtInt(oneInFloat) : '—') + '，一等奖约 1/' + fmtInt(totalCombos()) + '），未计入上述分布，所以这里是偏保守的下限；也未计入升级档、福运奖等临时特别规定。' +
      '即使把浮动奖算进来，长期期望返奖率仍明显低于 100%，坚持下去的期望仍是亏损。';
  }

  function buildLabAudit() {
    var sumEl = $('labAuditSummary'), tbl = $('labAuditTable'), illEl = $('labHotIllusion');
    if (!sumEl || !tbl) return;
    var rows = state.rows;
    var blocks = Core.chunkAudit(rows, { size: 500 });
    var bad = blocks.filter(function (b) { return b.flag === 'bad'; });
    var warn = blocks.filter(function (b) { return b.flag === 'warn'; });
    var startAfter = GAME.dataAudit && GAME.dataAudit.startAfter ? GAME.dataAudit.startAfter : null;
    var badNames = bad.map(function (b) { return b.from + '–' + b.to; }).join('、');
    var cleanN = startAfter ? rows.filter(function (r) { return String(r[1]) > startAfter; }).length : 0;

    var verdict;
    if (bad.length) {
      verdict = '<div class="stat-test-item rlab-verdict bad"><div class="k">体检结论</div><div class="v">⚠️ ' + bad.length + ' 个区块显著异常</div>' +
        '<div class="s">最早的 ' + bad.length + ' 个区块（' + esc(badNames) + '）' + FL + '出现次数显著偏离随机模型（p&lt;0.001），其余 ' + (blocks.length - bad.length - warn.length) +
        ' 个区块正常' + (warn.length ? '，另有 ' + warn.length + ' 个区块 p&lt;0.05' : '') +
        '。这种「整段整体偏高 / 偏低」更像早期数据录入或来源问题，而不是彩票本身有偏；做频率 / 冷热分析前建议剔除早期。</div></div>';
    } else {
      verdict = '<div class="stat-test-item rlab-verdict ok"><div class="k">体检结论</div><div class="v">✅ 未发现显著异常</div>' +
        '<div class="s">' + blocks.length + ' 个区块的 ' + FL + '分布与均匀随机模型一致（p 均 ≥0.001）' +
        (warn.length ? '；' + warn.length + ' 个区块 p&lt;0.05，在 ' + (blocks.length * 2) + ' 次检验里出现一两个属正常波动' : '') + '。</div></div>';
    }
    sumEl.innerHTML = '<div class="stat-test-box"><h3>分段卡方体检（每 500 期一块，从旧到新）</h3><div class="stat-test-grid">' +
      '<div class="stat-test-item"><div class="k">检查区块</div><div class="v">' + blocks.length + ' 块</div><div class="s">覆盖第 ' + esc(blocks[0].from) + ' 期（' + esc(blocks[0].fromDate) + '）至第 ' + esc(blocks[blocks.length - 1].to) + ' 期（' + esc(blocks[blocks.length - 1].toDate) + '），共 ' + rows.length + ' 期</div></div>' +
      '<div class="stat-test-item"><div class="k">显著异常（p&lt;0.001）</div><div class="v">' + bad.length + ' 块</div><div class="s">' + (bad.length ? esc(badNames) : '无') + '</div></div>' +
      verdict + '</div>' +
      (bad.length && startAfter ? (isAfterRange(state.range) && state.range.slice(6) === startAfter
        ? '<div class="rlab-actions"><span class="dim-color">当前统计范围已是 ' + esc(startAfter) + ' 之后（剔除早期异常数据），共 ' + cleanN + ' 期。</span></div>'
        : '<div class="rlab-actions"><button type="button" class="btn btn-primary btn-sm" id="labUseClean">把统计范围切到 ' + esc(startAfter) + ' 之后（' + cleanN + ' 期）</button><span class="dim-color">切换后全站频率、遗漏、预测等都会按剔除早期后的数据重算</span></div>') : '') +
      '</div>';

    var html = '<thead><tr><th>区块（期号）</th><th>年份</th><th>期数</th><th>' + FL + ' χ²</th><th>' + FL + ' p</th><th>' + BL + ' χ²</th><th>' + BL + ' p</th><th>判定</th></tr></thead><tbody>';
    blocks.forEach(function (b) {
      var badge = b.flag === 'bad' ? '<span class="badge cold">显著异常</span>' : b.flag === 'warn' ? '<span class="badge warn">p&lt;0.05</span>' : '<span class="badge good">正常</span>';
      var y1 = b.fromDate.slice(0, 4), y2 = b.toDate.slice(0, 4);
      html += '<tr' + (b.flag === 'bad' ? ' class="rlab-row-bad"' : '') + '><td>' + esc(b.from) + '–' + esc(b.to) + '</td><td>' + esc(y1) + (y1 !== y2 ? '–' + esc(y2) : '') + '</td><td>' + b.n + '</td>' +
        '<td>' + b.front.statistic + '</td><td>' + esc(pValueText(b.front.pValue)) + '</td>' +
        '<td>' + b.back.statistic + '</td><td>' + esc(pValueText(b.back.pValue)) + '</td><td>' + badge + '</td></tr>';
    });
    tbl.innerHTML = html + '</tbody>';

    if (illEl) {
      var allTop = topFrontCounts(rows, 5);
      if (bad.length && startAfter) {
        var clean = rows.filter(function (r) { return String(r[1]) > startAfter; });
        var cleanTop = topFrontCounts(clean, 5);
        var cf = {}, i;
        for (i = 0; i < clean.length; i++) clean[i][2].forEach(function (n) { cf[n] = (cf[n] || 0) + 1; });
        var arr = [];
        for (i = 1; i <= FRONT_MAX; i++) arr[i] = cf[i] || 0;
        var ut = Core.uniformityTest(arr, clean.length, FRONT_PICK, FRONT_MAX);
        illEl.innerHTML = '<h3>🔍 热号错觉：全历史热号是怎么被早期数据带偏的</h3>' +
          '<div class="rlab-vs">' +
          '<div class="rlab-vs-col"><div class="k">全部历史 ' + rows.length + ' 期 · ' + FL + '热号 TOP5</div><div class="rlab-top-list">' + topListHtml(allTop) + '</div></div>' +
          '<div class="rlab-vs-arrow">→</div>' +
          '<div class="rlab-vs-col clean"><div class="k">只看 ' + esc(startAfter) + ' 之后（' + clean.length + ' 期）· ' + FL + '热号 TOP5</div><div class="rlab-top-list">' + topListHtml(cleanTop) + '</div></div>' +
          '</div>' +
          '<p class="rules-note">剔除早期后 ' + FL + '均匀性检验 χ²=' + ut.statistic + '，df=' + ut.df + '，p=' + esc(pValueText(ut.pValue)) + '（与均匀随机一致）。全历史榜单里的 ' +
          pad2(allTop[0].num) + '、' + pad2(allTop[1].num) + ' 等「大热号」主要是 2007–2013 那两段异常数据贡献的；只看正常数据，冷热差距远没有全历史看起来那么大——照全历史热号选号没有依据。</p>';
      } else {
        var recent = rows.slice(0, 1000);
        var recentTop = topFrontCounts(recent, 5);
        illEl.innerHTML = '<h3>🔍 热号错觉：换个窗口，热号榜就换人</h3>' +
          '<div class="rlab-vs">' +
          '<div class="rlab-vs-col"><div class="k">全部历史 ' + rows.length + ' 期 · ' + FL + '热号 TOP5</div><div class="rlab-top-list">' + topListHtml(allTop) + '</div></div>' +
          '<div class="rlab-vs-arrow">→</div>' +
          '<div class="rlab-vs-col clean"><div class="k">近 ' + recent.length + ' 期 · ' + FL + '热号 TOP5</div><div class="rlab-top-list">' + topListHtml(recentTop) + '</div></div>' +
          '</div>' +
          '<p class="rules-note">同一份数据换个统计窗口，热号榜就换了一批号码；各区块的卡方检验也都与均匀随机一致——「热号」只是样本噪声，不代表下一期更容易开出。</p>';
      }
    }
  }

  function switchLabTab(tab) {
    labTab = tab === 'audit' ? 'audit' : 'sim';
    var isAudit = labTab === 'audit';
    var sim = $('labSim'), aud = $('labAudit');
    if (sim) sim.hidden = isAudit;
    if (aud) aud.hidden = !isAudit;
    var ts = $('labTabSim'), ta = $('labTabAudit');
    if (ts) { ts.classList.toggle('active', !isAudit); ts.setAttribute('aria-selected', isAudit ? 'false' : 'true'); }
    if (ta) { ta.classList.toggle('active', isAudit); ta.setAttribute('aria-selected', isAudit ? 'true' : 'false'); }
  }

  function buildRandomnessLab() {
    if (!$('labSim')) return;
    buildLabSim(labSimPeriods);
    buildLabAudit();
    switchLabTab(labTab);
  }

  // 跳到随机性实验室并切到指定页签（跨面板联动：频率提示、数据诊所都用它）
  function jumpToLab(tab) {
    switchLabTab(tab || 'sim');
    var sec = $('randomlab');
    if (sec && sec.getBoundingClientRect) {
      var margin = 0;
      try { margin = parseFloat(getComputedStyle(sec).scrollMarginTop) || 0; } catch (e) { margin = 0; }
      window.scrollTo({ top: Math.max(0, sec.getBoundingClientRect().top + (window.scrollY || 0) - margin), behavior: 'smooth' });
    }
    if (root.history && history.replaceState) history.replaceState(null, '', '#randomlab');
  }

  function bindRandomnessLabEvents() {
    var tabSim = $('labTabSim'), tabAudit = $('labTabAudit');
    if (tabSim) tabSim.addEventListener('click', function () { switchLabTab('sim'); });
    if (tabAudit) tabAudit.addEventListener('click', function () { switchLabTab('audit'); });
    var slider = $('labPeriods');
    if (slider) {
      slider.addEventListener('input', function () { var lb = $('labPeriodsLabel'); if (lb) lb.textContent = labPeriodText(+slider.value || 1560); });
      slider.addEventListener('change', function () { buildLabSim(+slider.value || 1560); });
    }
    [['labQuick1', 156], ['labQuick3', 468], ['labQuick10', 1560]].forEach(function (pair) {
      var b = $(pair[0]);
      if (b) b.addEventListener('click', function () { buildLabSim(pair[1]); });
    });
    var sec = $('randomlab');
    if (sec) sec.addEventListener('click', function (ev) {
      var id = ev.target && ev.target.id;
      if (id === 'labUseClean' && GAME.dataAudit && GAME.dataAudit.startAfter) useCleanRange();
    });
  }

  // ---------- 规则页「期望账」：把概率算成钱和时间 ----------
  function buildRulesExpect() {
    var box = $('rulesExpect');
    if (!box) return;
    var combos = totalCombos();
    var fullCost = combos * GAME.price;
    var pHead = 1 / combos;
    var years50 = Math.LN2 / pHead / DRAWS_PER_YEAR;
    var tosses = Math.round(Math.log(combos) / Math.LN2);
    var ps = (SAll && SAll.prizeStats) || {};
    var rate = (ps.overallRate != null && ps.overallRate > 0) ? ps.overallRate : null;
    var rateN = ps.payout ? ps.payout.length : 0;
    if (rate == null) rate = Core.payoutDistribution({}).expectedFixed / GAME.price;
    var cost = expMonthly * 12 * expYears;
    var tickets = Math.round(cost / GAME.price);
    var expBack = cost * rate;
    function tile(k, v, s, cls) {
      return '<div class="expect-tile' + (cls ? ' ' + cls : '') + '"><span class="k">' + k + '</span><b>' + v + '</b><span class="s">' + s + '</span></div>';
    }
    var note = $('expNote');
    if (note) note.textContent = rateN ? ('期望按全部历史 ' + fmtInt(rateN) + ' 期的加权返奖率 ' + pct(rate, 1) + ' 折算；实际结果波动极大') : '';
    box.innerHTML =
      '<div class="expect-grid">' +
      tile('总投入', fmtNum(cost) + ' 元', '每月 ' + expMonthly + ' 元 × ' + expYears + ' 年 = ' + fmtNum(tickets) + ' 注（每注 ' + GAME.price + ' 元）') +
      tile('期望拿回', '约 ' + fmtNum(Math.round(expBack)) + ' 元', '按历史加权返奖率 ' + pct(rate, 1) + ' 折算（含浮动奖）', 'pos') +
      tile('期望净亏', '约 ' + fmtNum(Math.round(cost - expBack)) + ' 元', '每投入 100 元，长期平均拿回约 ' + (rate * 100).toFixed(1) + ' 元', 'neg') +
      '</div>' +
      '<ul class="expect-facts">' +
      '<li><b>包圆全部组合要多少钱？</b>' + FL + ' C(' + FRONT_MAX + ',' + FRONT_PICK + ') × ' + BL + ' C(' + BACK_MAX + ',' + BACK_PICK + ') = <b>' + fmtNum(combos) + ' 注</b>，每注 ' + GAME.price + ' 元 → 一次性投入 <b>' + fmtNum(fullCost) + ' 元</b>（约 ' + (fullCost / 1e4).toFixed(1) + ' 万元）。就算全包，也只是保证中 1 注一等奖 + 一大批固定小奖，而一等奖单注封顶 1000 万，投入远大于回报——数学上必亏。</li>' +
      '<li><b>头奖有多难？</b>单注中一等奖概率 = 1 / ' + fmtNum(combos) + ' ≈ 1 / ' + (combos / 1e4).toFixed(1) + ' 万，约等于<b>连续抛 ' + tosses + ' 次硬币全部正面</b>（1 / 2^' + tosses + ' ≈ 1 / ' + fmtNum(Math.pow(2, tosses)) + '）。每期只买 1 注，想有 50% 的概率中一次头奖，平均要连买约 ' + fmtNum(Math.round(Math.LN2 / pHead)) + ' 期 ≈ <b>' + fmtNum(Math.round(years50)) + ' 年</b>。</li>' +
      '<li class="dim-color">返奖率 = 全部历史各期官方公告派奖总额 ÷ 当期销量（加权），含一、二等奖等浮动奖，会随奖池和派奖活动波动；以上只是概率与期望的数学事实，不构成任何投注建议。</li>' +
      '</ul>';
  }

  // ---------- 数据诊所 ----------
  // 模态框可访问性：记录触发元素、打开后聚焦弹窗内首个可聚焦控件、关闭时归还焦点
  var modalReturnFocus = null, modalActiveId = null;
  function focusablesIn(container) {
    if (!container || !container.querySelectorAll) return [];
    return Array.prototype.slice.call(container.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )).filter(function (el) { return !el.hidden; });
  }
  function focusSilently(el) {
    if (!el || !el.focus) return;
    try { el.focus({ preventScroll: true }); } catch (e) {
      try { el.focus(); } catch (e2) { /* 忽略 */ }
    }
  }
  function openModal(id) {
    var m = $(id);
    if (!m) return;
    if (m.hidden) {
      modalReturnFocus = document.activeElement;
      modalActiveId = id;
    }
    m.hidden = false;
    document.body.style.overflow = 'hidden';
    var list = focusablesIn(m);
    var target = m.querySelector('[data-autofocus]') || list[0] || null;
    if (target) focusSilently(target);
  }
  function closeModal(id) {
    var m = $(id);
    if (!m) return;
    var wasOpen = !m.hidden;
    m.hidden = true;
    document.body.style.overflow = '';
    if (wasOpen && modalActiveId === id) {
      var back = modalReturnFocus;
      modalReturnFocus = null;
      modalActiveId = null;
      focusSilently(back);
    }
  }

  function renderLocalQuality() {
    var box = $('dmQuality');
    if (!box) return;
    var report = Shared.analyzeDataQuality(state.rows);
    var c = report.counts;
    var meta = window[D.metaVar] || {};
    var source = meta.sourceInfo && meta.sourceInfo.primary ? meta.sourceInfo.primary : (meta.source || currentSourceLabel());
    var issueHtml = report.issues.length
      ? report.issues.slice(0, 5).map(function (x) {
          return '<li class="dm-issue ' + (x.level === 'error' ? 'bad' : 'warn') + '">' +
            esc(x.message) + (x.issue ? '（第 ' + esc(x.issue) + ' 期）' : '') + '</li>';
        }).join('')
      : '<li class="dm-issue ok">未发现结构、号码、奖级或日期异常</li>';
    box.innerHTML =
      '<div class="dm-summary">' +
        '<div class="dm-cell"><span>本地校验</span><b>' + (report.ok ? '结构通过' : '存在错误') + '</b></div>' +
        '<div class="dm-cell"><span>发现的问题</span><b>' + (report.issues.length ? report.issues.length + ' 项' : '无') + '</b></div>' +
      '</div>' +
      '<ul class="dm-issues">' + issueHtml + '</ul>' +
      // 规则版本 / 快照来源 / 缺失统计属于排查用信息，折叠起来不占主视觉
      '<details class="dm-more"><summary>技术细节：规则版本 / 快照来源 / 缺失统计</summary>' +
        '<div class="dm-summary">' +
          '<div class="dm-cell"><span>规则版本</span><b>' + esc(report.checks.rules.ruleVersion) + '</b></div>' +
          '<div class="dm-cell"><span>快照来源</span><b class="fs13">' + esc(source) + '</b></div>' +
          '<div class="dm-cell"><span>缺失奖池</span><b>' + c.missingPool + ' 期</b></div>' +
          '<div class="dm-cell"><span>缺失销量</span><b>' + c.missingSales + ' 期</b></div>' +
          '<div class="dm-cell"><span>缺开奖公告</span><b>' + c.missingAnnouncement + ' 期</b></div>' +
        '</div>' +
      '</details>';
    appendUniformity(box);
  }

  // 数据诊所里的「历史均匀性」摘要 + 一键跳到随机性实验室的数据体检页签
  function appendUniformity(box) {
    if (!box) return;
    var blocks = Core.chunkAudit(state.rows, { size: 500 });
    var bad = blocks.filter(function (b) { return b.flag === 'bad'; });
    var warn = blocks.filter(function (b) { return b.flag === 'warn'; });
    var detail;
    if (bad.length) {
      detail = '最早的 ' + bad.length + ' 个区块（' + bad.map(function (b) { return b.from + '–' + b.to; }).join('、') +
        '）' + FL + '分布显著偏离随机模型（p<0.001），其余 ' + (blocks.length - bad.length - warn.length) + ' 个区块正常；做频率 / 冷热分析前建议剔除早期。';
    } else {
      detail = '共 ' + blocks.length + ' 个 500 期区块，' + FL + '分布全部与均匀随机一致（p≥0.001）' +
        (warn.length ? '；' + warn.length + ' 块 p<0.05，属多重比较下的正常波动' : '') + '。';
    }
    var html = '<div class="dm-uniformity">' +
      '<div class="dm-uni-text"><b>历史均匀性</b> <span class="dm-uni-flag ' + (bad.length ? 'bad' : 'ok') + '">' +
      (bad.length ? '发现 ' + bad.length + ' 个显著异常区块' : '未发现显著异常') + '</span>' +
      '<div class="dm-uni-detail">' + esc(detail) + '</div></div>' +
      '<button type="button" class="btn btn-ghost" id="dmGoLab">查看数据体检 →</button></div>';
    box.innerHTML += html;
  }

  // 在线比对：联网取近期期号序列与本地快照核对；在线源不可用时退回本地规则判断
  function renderOnlineVerify() {
    var box = $('dmOnline');
    if (!box) return;
    if (!Sources || typeof Sources.verifyContinuity !== 'function') { box.innerHTML = ''; return; }
    box.innerHTML = '<div class="dm-source"><span class="st"></span><span class="nm">在线比对</span><span class="ms">正在联网核对近期期号…</span><span class="rt">请稍候</span></div>';
    Sources.verifyContinuity(state.rows, EP.healthArgs || { jsonp: true, timeout: 10000 }).then(function (v) {
      if (!v.online) {
        box.innerHTML = '<div class="dm-source"><span class="st bad"></span><span class="nm">在线比对</span><span class="ms">在线源不可用（' + esc(v.reason) + '），以下为本地规则判断</span></div>';
        return;
      }
      var src = '来源：' + esc(v.sourceName) + ' · 近期 ' + v.totalOnline + ' 期';
      var parts = [];
      // 在线只返回近期窗口：missing（在线有、本地无）才是可判定的缺期；
      // extra 受窗口覆盖限制不具结论性，这里不展示为问题，避免把历史期误报成本地多出。
      if (!v.missing.length) {
        parts.push('<li class="dm-issue ok">近期在线序列与本地一致，未发现缺期或跳号（' + src + '）</li>');
      } else {
        parts.push('<li class="dm-issue bad">本地缺少 ' + v.missing.length + ' 期：' + esc(v.missing.slice(0, 10).join('、')) + (v.missing.length > 10 ? ' 等' : '') + '</li>');
        parts.push('<li class="dm-issue ok">在线比对（' + src + '）</li>');
      }
      box.innerHTML = '<ul class="dm-issues">' + parts.join('') + '</ul>';
    }).catch(function (e) {
      box.innerHTML = '<div class="dm-source"><span class="st bad"></span><span class="nm">在线比对</span><span class="ms">核对失败：' + esc(e.message) + '</span></div>';
    });
  }

  function renderDataSummary() {
    var m = state.meta || {}, rows = state.rows, last = rows[0];
    var meta = window[D.metaVar] || {};
    var dataTime = m.fetchedAt
      ? fmtTime(m.fetchedAt)
      : (meta.generatedAt ? fmtTime(new Date(meta.generatedAt).getTime()) : '随 ' + D.name + ' 发布');
    $('dmSummary').innerHTML =
      '<div class="dm-cell"><span>当前数据源</span><b>' + esc(currentSourceLabel()) + '</b></div>' +
      '<div class="dm-cell"><span>最新一期</span><b>第 ' + esc(last[0]) + ' 期</b></div>' +
      '<div class="dm-cell"><span>覆盖期数</span><b>' + rows.length + ' 期</b></div>' +
      '<div class="dm-cell"><span>数据时间</span><b class="fs13">' + esc(dataTime) + '</b></div>';
    renderLocalQuality();
  }

  function probeSources() {
    var box = $('dmSources');
    if (!Sources) {
      box.innerHTML = '<div class="dm-source"><span class="st bad"></span><span class="nm">数据源模块</span><span class="ms">未加载 js/' + GAME.id + '-sources.js</span></div>';
      return;
    }
    box.innerHTML = '<div class="dm-source"><span class="st"></span><span class="nm">正在检测…</span><span class="ms">' + esc(cfg.healthTitle) + '</span><span class="rt">请稍候</span></div>';
    Sources.health(EP.healthArgs || { jsonp: true, timeout: 10000 }).then(function (list) {
      box.innerHTML = list.map(function (r) {
        var ms = r.ok
          ? '最新 ' + r.latest + ' 期' + (r.total ? ' · 共 ' + r.total + ' 期' : '')
          : r.error;
        return '<div class="dm-source"><span class="st ' + (r.ok ? 'ok' : 'bad') + '"></span><span class="nm">' + esc(r.name) + '</span><span class="ms">' + esc(ms) + '</span><span class="rt">' + r.latency + ' ms</span></div>';
      }).join('') +
      '<div class="dm-source"><span class="st ok"></span><span class="nm">GitHub Actions</span><span class="ms">' + esc(cfg.actionsText) + '</span><span class="rt">定时</span></div>' +
      (cfg.repoFallbackNote ? '<div class="dm-source"><span class="st ok"></span><span class="nm">仓库兜底</span><span class="ms">' + esc(cfg.repoFallbackNote) + '</span><span class="rt">备用</span></div>' : '');
    }).catch(function (e) {
      box.innerHTML = '<div class="dm-source"><span class="st bad"></span><span class="nm">检测失败</span><span class="ms">' + esc(e.message) + '</span></div>';
    });
  }

  function openDataModal() {
    renderDataSummary();
    openModal('dataModal');
    renderOnlineVerify();
    probeSources();
  }

  // ---------- 分享图 ----------
  function openShare() {
    if (!Share) { toast('分享图模块未加载', false); return; }
    if (!predScores) { toast('请先在预测面板生成一组号码', false); return; }
    var m = Core.PRED_METHODS[predMethod];
    var fTop = Core.topN(predScores.sc.sF, FRONT_MAX, 6);
    var bTop = Core.topN(predScores.sc.sB, BACK_MAX, 3);
    var tickets = Core.predictMethod(predMethod, predScores.st, 3);
    var bt = lastBacktest && lastBacktest.byMethod ? lastBacktest.byMethod[predMethod] : null;
    var data = {
      nextIssue: String(Number(SAll.lastDraw[0]) + 1).padStart(GAME.issueDigits, '0'),
      latestIssue: SAll.lastDraw[0],
      latestDate: SAll.lastDraw[1],
      method: m.name,
      desc: m.desc,
      front: tickets[0].f,
      back: tickets[0].b,
      topF: fTop.map(function (x) { return x.num; }),
      topB: bTop.map(function (x) { return x.num; }),
      tickets: tickets.map(function (t) { return { f: t.f, b: t.b }; }),
      backtest: bt ? {
        periods: lastBacktest.periods, trials: lastBacktest.trials,
        winRate: bt.winRate, baseline: lastBacktest.baseline.winRate, avgPrize: bt.avgPrize
      } : null,
      total: SAll.n,
      range: rangeLabel(state.range, true),
      generatedAt: Date.now()
    };
    var canvas = $('shareCanvas');
    Share.render(canvas, data);
    try { $('btnDownloadShare').href = canvas.toDataURL('image/png'); } catch (e) { /* 跨域画布不会发生 */ }
    openModal('shareModal');
  }

  function initModals() {
    document.querySelectorAll('[data-close]').forEach(function (el) {
      el.addEventListener('click', function () { closeModal(el.getAttribute('data-close')); });
    });
    document.addEventListener('keydown', function (ev) {
      var open = null;
      document.querySelectorAll('.modal:not([hidden])').forEach(function (m) { if (!open) open = m; });
      if (!open) return;
      if (ev.key === 'Escape') {
        ev.preventDefault();
        closeModal(open.id);
        return;
      }
      if (ev.key === 'Tab') {
        // 焦点循环：Tab / Shift+Tab 不逃出当前打开的弹窗
        var list = focusablesIn(open);
        if (!list.length) return;
        var first = list[0], last = list[list.length - 1];
        var active = document.activeElement;
        if (ev.shiftKey && (active === first || active === open)) { ev.preventDefault(); focusSilently(last); }
        else if (!ev.shiftKey && active === last) { ev.preventDefault(); focusSilently(first); }
      }
    });
    // 数据诊所 →「查看数据体检」：关弹窗并跳到随机性实验室的体检页签
    var dmQ = $('dmQuality');
    if (dmQ) dmQ.addEventListener('click', function (ev) {
      if (ev.target && ev.target.id === 'dmGoLab') { closeModal('dataModal'); jumpToLab('audit'); }
    });
    ['btnDataHealth', 'dataChip'].forEach(function (id) {
      var el = $(id);
      if (el) el.addEventListener('click', openDataModal);
    });
    if ($('dmHealth')) $('dmHealth').addEventListener('click', probeSources);
    if ($('dmUpdate')) $('dmUpdate').addEventListener('click', function () { closeModal('dataModal'); doUpdate(); });
    if ($('btnShare')) $('btnShare').addEventListener('click', openShare);
    if ($('btnDownloadShare')) {
      $('btnDownloadShare').addEventListener('click', function (ev) {
        if (!this.href || this.href.indexOf('data:image') !== 0) { ev.preventDefault(); toast('分享图尚未生成', false); }
      });
    }
  }

  // ---------- 渲染总入口（由插件宿主统一调度） ----------
  function legacyRenderAll() {
    buildOverview();
    buildHero();
    buildLatest();
    buildPoolTrend();
    buildTrendGrids();
    buildFreq();
    buildOmitTables();
    buildSum();
    buildDist();
    buildSpan();
    buildRepeat();
    buildMod3();
    if (BZ) buildBackzone();
    buildMatrix();
    buildCooccur();
    buildCombos();
    buildPrize();
    buildPrediction();
    renderRecords();
    buildRandomnessLab();
  }

  function renderAll() {
    if (pluginHost && pluginHost.isStarted()) {
      pluginHost.renderAll();
    } else if (!pluginHost) {
      legacyRenderAll();
    }
    buildRulesExpect();
    renderTrendDetail();
    Charts.redrawAll();
    markScrollableTables();
    renderPluginCenter();
  }
  function renderTrendDetail() { renderMatrixDetail($('trendDetail')); }

  // ---------- 插件事件绑定（由各插件 bind 钩子调用；停用插件后不再重新绑定） ----------
  function bindVisualizationEvents() {
    // 走势图范围与遗漏显示
    $('trendRangeBar').addEventListener('click', function (ev) {
      var b = ev.target.closest('button[data-r]');
      if (!b) return;
      trendRange = +b.dataset.r;
      document.querySelectorAll('#trendRangeBar button[data-r]').forEach(function (x) {
        x.classList.remove('btn-primary'); x.classList.add('btn-ghost');
      });
      b.classList.remove('btn-ghost'); b.classList.add('btn-primary');
      buildTrendGrids();
    });
    $('trendOmit').addEventListener('change', function (ev) {
      trendShowOmit = ev.target.checked;
      buildTrendGrids();
    });
    $('trendFront').addEventListener('click', onTrendClick);
    $('trendBack').addEventListener('click', onTrendClick);

    // 号码矩阵
    ['frontGrid', 'backGrid'].forEach(function (id) {
      $(id).addEventListener('click', function (ev) {
        var b = ev.target.closest('.gball');
        if (!b) return;
        selNum = { zone: b.dataset.zone, num: +b.dataset.num };
        buildMatrix();
        buildTrendGrids();
        renderTrendDetail();
      });
    });
  }

  function bindFrequencyEvents() {
    // 早期数据提示条：一键切到剔除早期档 / 跳到数据体检
    var early = $('freqEarlyNote');
    if (early) early.addEventListener('click', function (ev) {
      var id = ev.target && ev.target.id;
      if (id === 'freqUseClean') useCleanRange();
      else if (id === 'freqGoLab') jumpToLab('audit');
    });
    // 遗漏表排序
    ['omitFrontTable', 'omitBackTable'].forEach(function (id) {
      $(id).addEventListener('click', function (ev) {
        var th = ev.target.closest('th');
        if (!th || !th.dataset.k) return;
        var zone = id === 'omitFrontTable' ? 'front' : 'back';
        var st = omitSort[zone];
        if (st.key === th.dataset.k) st.asc = !st.asc;
        else { st.key = th.dataset.k; st.asc = (th.dataset.k === 'num' || th.dataset.k === 'avgOmit' || th.dataset.k === 'maxOmit'); }
        buildOmitTables();
      });
    });
  }

  function bindPickEvents() {
    var pickCheckEl = $('pickCheckResult');
    if (pickCheckEl) pickCheckEl.addEventListener('click', function (ev) {
      if (ev.target && ev.target.id === 'btnPickCheckMore') {
        pickCheckExpanded = !pickCheckExpanded;
        if (lastPicks) pickCheckLatest();
      }
    });
    // 选号
    $('btnRandom').addEventListener('click', function () { renderPicks('random'); });
    $('btnHot').addEventListener('click', function () { renderPicks('hot'); });
    $('btnOmit').addEventListener('click', function () { renderPicks('omit'); });
    $('btnBalance').addEventListener('click', function () { renderPicks('balance'); });
    $('btnCopy').addEventListener('click', copyPicks);
    $('btnPickCheck').addEventListener('click', pickCheckLatest);
  }

  function bindPredictionEvents() {
    // 预测方法
    $('predBar').addEventListener('click', function (ev) {
      var b = ev.target.closest('button[data-m]');
      if (!b || !b.dataset || !b.dataset.m) return;
      selectPredMethod(b.dataset.m);
    });
    $('btnBacktest').addEventListener('click', runBacktest);
    $('btnExpRun').addEventListener('click', runExperiment);
    $('btnBtSeed').addEventListener('click', function () {
      btSeed = (btSeed * 48271) % 2147483647;
      if (btSeed < 1) btSeed = 20260101;
      runBacktest();
    });
    $('btTable').addEventListener('click', function (ev) {
      var tr = ev.target.closest('tr[data-m]');
      if (!tr || !tr.dataset || !tr.dataset.m) return;
      var mm = tr.dataset.m;
      selectPredMethod(mm);
      toast('已切换预测方法：' + (Core.PRED_METHODS[mm] || {}).name, true);
    });
  }

  function bindRecordsEvents() {
    // 记录表
    $('recordTable').addEventListener('click', function (ev) {
      var issueEl = ev.target.closest('.rec-issue');
      if (issueEl) {
        var term = issueEl.closest('tr').dataset.issue;
        Check.fillTerm(term);
        document.getElementById('check').scrollIntoView({ behavior: 'smooth' });
        toast('已填入期号 ' + term + '，点击「🎯 判定中奖」即可', true);
        return;
      }
      var tr = ev.target.closest('tr[data-issue]');
      if (!tr) return;
      var issue = tr.dataset.issue;
      // 收起时要删除键，而不是置为 false——否则「已展开 N 期公告」会把已收起/翻页前的期数也算进去
      if (recOpen[issue]) delete recOpen[issue]; else recOpen[issue] = true;
      renderRecords();
    });
    $('btnPrev').addEventListener('click', function () { recPage--; renderRecords(); });
    $('btnNext').addEventListener('click', function () { recPage++; renderRecords(); });
    $('recordCount').addEventListener('change', function (ev) { recPageSize = +ev.target.value; recPage = 0; renderRecords(); });
    $('searchIssue').addEventListener('input', function (ev) { recQuery = ev.target.value.trim(); recPage = 0; renderRecords(); });
    $('btnExportCSV').addEventListener('click', exportCSV);
  }

  function bindPluginPanelsLegacy() {
    bindVisualizationEvents();
    bindFrequencyEvents();
    bindPickEvents();
    bindPredictionEvents();
    bindRecordsEvents();
  }

  // ---------- 核心事件绑定（全局控件） ----------
  function bindEvents() {
    $('btnUpdate').addEventListener('click', doUpdate);
    if ($('btnSaveData')) $('btnSaveData').addEventListener('click', doSaveData);
    $('btnReset').addEventListener('click', doReset);
    $('btnTheme').addEventListener('click', function () {
      applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
    });
    $('globalRange').addEventListener('change', function (ev) { setRange(ev.target.value); });
    // 规则页「期望账」：改预算 / 年数即时重算
    if ($('expMonthly')) $('expMonthly').addEventListener('change', function (ev) { expMonthly = +ev.target.value || 20; buildRulesExpect(); });
    if ($('expYears')) $('expYears').addEventListener('change', function (ev) { expYears = +ev.target.value || 10; buildRulesExpect(); });

    // 快捷键：/ 聚焦搜索；Esc 关闭 toast
    document.addEventListener('keydown', function (ev) {
      var tag = (document.activeElement && document.activeElement.tagName) || '';
      if (ev.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
        ev.preventDefault();
        $('searchIssue').focus();
      } else if (ev.key === 'Escape') {
        $('toast').className = 'toast';
      } else if ((ev.key === 't' || ev.key === 'T') && tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
        applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
      } else if ((ev.key === 'u' || ev.key === 'U') && tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
        doUpdate();
      }
    });

    // 面板折叠（状态记忆）
    var collapsedMap = recall(COLLAPSE_KEY, {}) || {};
    document.querySelectorAll('.panel-toggle').forEach(function (btn) {
      var panel = btn.closest('.panel');
      var body = panel.querySelector('.panel-body');
      var pid = panel.id;
      if (collapsedMap[pid]) {
        body.classList.add('collapsed');
        panel.classList.add('collapsed');
        btn.textContent = '▸';
        btn.title = '展开';
      }
      btn.addEventListener('click', function () {
        var collapsed = body.classList.toggle('collapsed');
        panel.classList.toggle('collapsed', collapsed);
        btn.textContent = collapsed ? '▸' : '▾';
        btn.title = collapsed ? '展开' : '折叠 / 展开';
        collapsedMap[pid] = collapsed ? 1 : 0;
        store(COLLAPSE_KEY, collapsedMap);
        if (!collapsed) requestAnimationFrame(function () { Charts.redrawAll(); markScrollableTables(); });
      });
    });

    // 回到顶部 / 跳到底部
    window.addEventListener('scroll', function () {
      $('backtop').classList.toggle('show', window.scrollY > 600);
      var nearBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 700;
      $('backbottom').classList.toggle('show', window.scrollY > 600 && !nearBottom);
    }, { passive: true });
    $('backbottom').addEventListener('click', function (ev) {
      ev.preventDefault();
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
    });

    // 页内锚点（导航、品牌、查看最新一期、回到顶部）：统一用 JS 定位滚动，
    // 不依赖浏览器原生 hash 跳转——部分内核在连续锚点跳转时会把落点算回上一分区，
    // 这里显式计算目标位置并只更新地址栏 hash（replaceState 不触发原生滚动）。
    document.addEventListener('click', function (ev) {
      if (ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
      var link = ev.target && ev.target.closest ? ev.target.closest('a[href^="#"]') : null;
      if (!link || link.id === 'backbottom') return;
      var href = link.getAttribute('href');
      var el = href && href.length > 1 ? document.getElementById(href.slice(1)) : null;
      if (!el) return;
      ev.preventDefault();
      var margin = parseFloat(getComputedStyle(el).scrollMarginTop) || 0;
      var top = Math.max(0, el.getBoundingClientRect().top + window.scrollY - margin);
      var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top: top, behavior: reduce ? 'auto' : 'smooth' });
      if (history.replaceState) history.replaceState(null, '', '#' + href.slice(1));
    });

    // 吸顶栏高度变化 → 修正锚点偏移
    function updateScrollOffset() {
      var tb = document.querySelector('.topbar');
      document.documentElement.style.setProperty('--scroll-offset', ((tb ? tb.offsetHeight : 96) + 10) + 'px');
    }
    updateScrollOffset();

    // 导航高亮（scrollspy）+ 让当前项始终滚动可见
    var navLinks = document.querySelectorAll('#mainNav a');
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        navLinks.forEach(function (a) {
          var on = a.dataset.sec === en.target.id;
          a.classList.toggle('active', on);
          if (on && a.scrollIntoView) a.scrollIntoView({ inline: 'center', block: 'nearest' });
        });
      });
    }, { rootMargin: '-20% 0px -65% 0px' });
    document.querySelectorAll('section[id]').forEach(function (el) { io.observe(el); });

    var resizeTimer = null, lastNarrow = isNarrowViewport();
    window.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        Charts.redrawAll(); updateScrollOffset(); markScrollableTables();
        // 跨过 640px 断点（横竖屏切换 / 拖窗口）时，遗漏表按新列序重排
        var nowNarrow = isNarrowViewport();
        if (nowNarrow !== lastNarrow) { lastNarrow = nowNarrow; buildOmitTables(); }
      }, 200);
    });

    // 宿主不可用时兜底：仍按传统方式绑定各面板事件
    if (!pluginHost) bindPluginPanelsLegacy();
  }

  // ---------- 玩法实验室初始化（pick-lab-tool 插件 setup 阶段调用） ----------
  function initPickLab() {
    if (!window.PickLab || !$('pickLab')) return;
    pickLab = window.PickLab.create({
      root: $('pickLab'),
      config: {
        front: { label: FL, max: FRONT_MAX, need: FRONT_PICK, bigThreshold: GAME.front.bigThreshold },
        back: { label: BL, max: BACK_MAX, need: BACK_PICK, bigThreshold: GAME.back.bigThreshold },
        price: GAME.price,
        maxTickets: GAME.maxTickets
      },
      getStats: function () {
        var fo = {}, bo = {};
        S.frontOmit.forEach(function (r) { fo[r.num] = r.curOmit; });
        S.backOmit.forEach(function (r) { bo[r.num] = r.curOmit; });
        return {
          frontFreq: S.frontFreq, backFreq: S.backFreq,
          frontOmit: fo, backOmit: bo,
          frontAvgSum: S.sumStats.avg,
          backAvgSum: S.backSumStats.avg
        };
      },
      onGenerate: function (notes, meta) {
        pickCheckExpanded = false;
        lastPicks = { kind: 'lab', label: meta.label, notes: notes };
        var box = document.getElementById('pickCheckResult');
        if (box) box.innerHTML = '';
      },
      onInvalidate: function () {
        if (lastPicks && lastPicks.kind === 'lab') lastPicks = classicPicks;
        var box = document.getElementById('pickCheckResult');
        if (box) box.innerHTML = '';
      },
      toast: toast
    });
  }

  // ---------- 初始化 ----------
  function init() {
    initTheme();
    initPluginHost();
    Charts.attachHover();
    bindEvents();
    bindPluginCenter();
    decoratePanelHeads();
    initModals();
    initScrollProgress();

    var savedRange = recall(RANGE_KEY, 0);
    state.range = isAfterRange(savedRange) ? String(savedRange) : (+savedRange || 0);
    $('globalRange').value = String(state.range);

    var initial = pickInitialRows();
    applyData(initial.rows, initial.meta);
    updateDataSourceHint();
    startPluginHost();
    updateChip();
    renderPicks('random');

    // 静默检查新数据：优先直连公开开奖接口查最新一页；在线源不可用再退回对比仓库数据文件
    function autoCheckNew() {
      // 本地文件模式没有服务器代理，只读对比云端 latest.json；发现新数据只提醒，不写盘。
      if (location.protocol === 'file:') { checkRemoteLatest(); return; }
      // 缓存很新时才跳过；若已错过最新一期开奖，则必须继续检查，避免看不到新开奖
      if (state.meta.source === 'cache' && state.meta.fetchedAt && Date.now() - state.meta.fetchedAt < 3600 * 1000) return;
      if (cfg.autoCheckLatestGuard) {
        var pv = Shared.prevDrawInfo ? Shared.prevDrawInfo() : null;
        var hasLatestDraw = pv && String((state.rows[0] && state.rows[0][1]) || '') >= Shared.fmtDate(pv.time);
        if (state.meta.source === 'cache' && state.meta.fetchedAt &&
          Date.now() - state.meta.fetchedAt < 12 * 3600 * 1000 && hasLatestDraw) return;
      }
      if (!Sources) { checkRepoNew(); return; }
      var opts = { existingRows: state.rows, maxNewPages: 1, timeout: 8000, jsonp: true };
      var extra = EP.updateArgs || {};
      Object.keys(extra).forEach(function (k) { opts[k] = extra[k]; });
      Sources.update(opts).then(function (res) {
        if (res.mode === 'none' || !res.added) return;
        pendingUpdate = { rows: res.rows, added: res.added, source: 'online', sourceName: res.sourceName, at: Date.now() };
        toast('发现 ' + res.added + ' 期新数据（可更新至第 ' + res.rows[0][0] + ' 期）', null,
          { label: '立即更新', onClick: applyPendingUpdate });
      }).catch(function () {
        // 在线数据源不可用时，退回对比仓库数据文件，至少能提示 Action 同步来的新数据
        if (IS_LOCAL) return;
        checkRepoNew();
      });
    }

    function checkRepoNew() {
      loadLatestDataJs().then(function (latest) {
        var curLatest = String((state.rows[0] && state.rows[0][0]) || '');
        var newLatest = String((latest[0] && latest[0][0]) || '');
        if (newLatest <= curLatest) return;
        pendingUpdate = { rows: latest, added: Math.max(0, latest.length - state.rows.length), source: 'repo', sourceName: '仓库同步数据', at: Date.now() };
        toast('发现新数据（可更新至第 ' + newLatest + ' 期）', null,
          { label: '立即更新', onClick: applyPendingUpdate });
      }).catch(function () { /* 静默失败 */ });
    }
    setTimeout(autoCheckNew, 800);

    // 离线可用（仅 http(s) 下注册；file:// 与不支持的环境自动跳过）
    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js').catch(function () { /* 忽略 */ });
      });
    }
  }

      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
      else init();
    }
  };
})(typeof window !== 'undefined' ? window : this);
//（注：内容由AI生成）

