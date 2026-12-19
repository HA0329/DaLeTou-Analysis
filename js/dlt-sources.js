/*
 * DltSources — 开奖数据源适配层（浏览器 / Node 共用，零依赖）
 *
 * 为什么单独抽出这一层：
 *   1) update.js（命令行 / GitHub Actions）、server.js（本地代理）、页面「在线更新」
 *      过去各自实现了一套抓取逻辑，数据源一换就要改三处；
 *   2) 体彩官网接口对机房 IP 会返回 567 拦截页（GitHub Actions runner 必现），
 *      需要可插拔的备用源与自动降级；
 *   3) 每次抓取都要做同样的超时、重试、去重、排序与全量校验。
 *
 * 数据源：
 *   - sporttery：中国体育彩票官网 JSON 接口（官方、字段最全，国内网络可用）
 *   - zhcw：中彩网公开 JSON 接口（字段同样完整，含奖池 / 销量 / 各奖级公告）
 *   - browser：可选的无头浏览器兜底（仅 Node，需安装 playwright），
 *              用于 GitHub Actions 等被 WAF 拦截的环境
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./dlt-shared.js'));
  else root.DltSources = factory(root.DltShared);
})(typeof self !== 'undefined' ? self : this, function (Shared) {
  'use strict';

  var SPORTTERY_API = 'https://webapi.sporttery.cn/gateway/lottery/getHistoryPageListV1.qry';
  var ZHCW_API = 'https://jc.zhcw.com/port/client_json.php';
  var ZHCW_LOTTERY_ID = 281;          // 中彩网彩种编号：超级大乐透
  var ZHCW_ISSUE_COUNT = 3000;        // 足够覆盖全部历史（当前约 2958 期）
  var SINA_API = 'https://mix.lottery.sina.com.cn/gateway/index/entry';
  var SINA_LOTTO_TYPE = 201;          // 新浪彩票彩种编号：超级大乐透
  var PAGE_SIZE = 100;
  var DEFAULT_TIMEOUT = 15000;
  var USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36';

  var PRIZE_NAME = { 1: '一等奖', 2: '二等奖', 3: '三等奖', 4: '四等奖', 5: '五等奖', 6: '六等奖', 7: '七等奖', 8: '八等奖', 9: '九等奖' };

  // ---------- 小工具 ----------
  function toNum(v) {
    var n = Number(String(v == null ? '' : v).replace(/,/g, ''));
    return Number.isFinite(n) && n > 0 ? n : 0;
  }
  function toOptional(v) {
    if (v == null || String(v).trim() === '' || String(v).trim() === '---') return null;
    var n = Number(String(v).replace(/,/g, ''));
    return Number.isFinite(n) && n >= 0 ? n : null;
  }
  function splitNums(s) {
    return String(s == null ? '' : s).trim().split(/\s+/).filter(Boolean).map(Number);
  }
  function issueKey(v) { return String(v == null ? '' : v).trim(); }
  function itemIssue(adapter, it) {
    if (adapter.id === 'zhcw') return issueKey(it.issue);
    if (adapter.id === 'sina') return issueKey(it.issueNo);
    return issueKey(it.lotteryDrawNum);
  }

  // ---------- 中彩网记录 → 紧凑行 ----------
  // 中彩网字段：issue / openTime / frontWinningNum / backWinningNum /
  //            prizePoolMoney（开奖后滚存）/ saleMoney / winnerDetails[]
  function zhcwToRow(it) {
    if (!it) throw new Error('中彩网记录为空');
    var issue = issueKey(it.issue);
    if (!/^\d{5}$/.test(issue)) throw new Error('中彩网期号异常：' + it.issue);
    var front = splitNums(it.frontWinningNum);
    var back = splitNums(it.backWinningNum);
    if (front.length !== Shared.FRONT_PICK || back.length !== Shared.BACK_PICK) {
      throw new Error('第 ' + issue + ' 期开奖号码异常：' + it.frontWinningNum + ' / ' + it.backWinningNum);
    }
    var prizes = [];
    (it.winnerDetails || []).forEach(function (d) {
      var name = PRIZE_NAME[Number(d && d.awardEtc)];
      if (!name) return;
      var base = d.baseBetWinner;
      if (base && base.awardNum !== '' && base.awardNum != null) {
        prizes.push([name, toNum(base.awardNum), toNum(base.awardMoney)]);
      }
      var add = d.addToBetWinner;
      if (add && add.awardNum !== '' && add.awardNum != null) {
        prizes.push([name + '(追加)', toNum(add.awardNum), toNum(add.awardMoney)]);
      }
    });
    return [issue, String(it.openTime || '').slice(0, 10), front, back, toOptional(it.prizePoolMoney), toOptional(it.saleMoney), prizes];
  }

  // ---------- HTTP ----------
  function isBrowser() { return typeof window !== 'undefined' && typeof document !== 'undefined'; }

  function httpError(res, body) {
    var snippet = String(body || '').replace(/\s+/g, ' ').slice(0, 80);
    if (res.status === 567 || /安全策略|访问已被限制|Access Restricted/i.test(snippet)) {
      return new Error('被官网 WAF 拦截（HTTP ' + res.status + '），该网络环境无法直连');
    }
    return new Error('HTTP ' + res.status + (snippet ? '：' + snippet : ''));
  }

  async function requestJson(url, opts) {
    opts = opts || {};
    var timeout = opts.timeout || DEFAULT_TIMEOUT;
    var retries = opts.retries == null ? 2 : opts.retries;
    var lastErr = null;

    function once() {
      var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, timeout) : null;
      return fetch(url, {
        headers: opts.headers || { 'Accept': 'application/json, text/javascript, */*; q=0.01' },
        signal: ctrl ? ctrl.signal : undefined
      }).then(function (res) {
        var body = typeof res.text === 'function'
          ? res.text()
          : res.json().then(function (obj) { return JSON.stringify(obj); });
        return body.then(function (text) {
          if (!res.ok) throw httpError(res, text);
          var trimmed = String(text).trim();
          if (!trimmed) throw new Error('接口返回空内容（可能被 WAF 拦截）');
          if (trimmed.charAt(0) === '<') throw new Error('接口返回 HTML（被 WAF 拦截，HTTP ' + res.status + '）');
          try { return JSON.parse(trimmed); }
          catch (e) { throw new Error('接口返回的不是合法 JSON'); }
        });
      }).finally(function () { if (timer) clearTimeout(timer); });
    }

    for (var attempt = 0; attempt <= retries; attempt++) {
      try {
        return await once();
      } catch (e) {
        lastErr = e;
        if (attempt < retries) await new Promise(function (r) { setTimeout(r, 700 * (attempt + 1)); });
      }
    }
    throw lastErr;
  }

  // JSONP：浏览器跨域读取中彩网接口（该接口支持 callback 参数）
  function requestJsonp(url, timeout) {
    return new Promise(function (resolve, reject) {
      var cb = '__dlt_jsonp_' + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
      var script = document.createElement('script');
      var done = false;
      var timer = setTimeout(function () { cleanup(); reject(new Error('JSONP 请求超时')); }, timeout || 20000);
      function cleanup() {
        done = true;
        clearTimeout(timer);
        try { delete window[cb]; } catch (e) { window[cb] = undefined; }
        if (script.parentNode) script.parentNode.removeChild(script);
      }
      window[cb] = function (data) { if (done) return; cleanup(); resolve(data); };
      script.onerror = function () { if (done) return; cleanup(); reject(new Error('JSONP 请求失败（可能被 WAF 拦截）')); };
      script.src = url + (url.indexOf('?') < 0 ? '?' : '&') + 'callback=' + cb;
      document.head.appendChild(script);
    });
  }

  // ---------- 数据源适配器 ----------
  var SPORTTERY = {
    id: 'sporttery',
    name: '中国体育彩票官网',
    note: '官方接口，字段最全；机房 / 海外 IP 可能被 WAF 拦截',
    pageSize: PAGE_SIZE,
    url: function (pageNo, pageSize) {
      return SPORTTERY_API + '?gameNo=85&provinceId=0&pageSize=' + pageSize + '&isVerify=1&pageNo=' + pageNo;
    },
    request: function (pageNo, opts) {
      var base = opts.sportteryBase || SPORTTERY_API;
      var url = base + (base.indexOf('?') < 0 ? '?' : '&') + 'gameNo=85&provinceId=0&pageSize=' + (opts.pageSize || PAGE_SIZE) + '&isVerify=1&pageNo=' + pageNo;
      // 浏览器端只发送 CORS 安全头，避免触发预检（官网对 OPTIONS 的支持并不稳定）；
      // Node（update.js / CI）才附带 UA / Referer / X-Requested-With 以降低被 WAF 拦截的概率。
      var headers = { 'Accept': 'application/json, text/javascript, */*; q=0.01' };
      if (!isBrowser()) {
        headers['User-Agent'] = USER_AGENT;
        headers['Referer'] = 'https://static.sporttery.cn/';
        headers['X-Requested-With'] = 'XMLHttpRequest';
      }
      return requestJson(url, {
        timeout: opts.timeout, retries: opts.retries,
        headers: headers
      });
    },
    parse: function (j) {
      if (!j || j.success === false || !j.value || !Array.isArray(j.value.list)) throw new Error('官网接口返回格式异常');
      return { list: j.value.list, total: Number(j.value.total) || j.value.list.length };
    },
    toRow: function (it) { return Shared.toRow(it); }
  };

  var ZHCW = {
    id: 'zhcw',
    name: '中彩网开奖数据',
    note: '公开接口，含奖池 / 销量 / 完整奖级公告；与官网数据一致',
    pageSize: PAGE_SIZE,
    url: function (pageNo, pageSize) {
      return ZHCW_API + '?transactionType=10001001&lotteryId=' + ZHCW_LOTTERY_ID + '&issueCount=' + ZHCW_ISSUE_COUNT +
        '&type=0&pageNum=' + pageNo + '&pageSize=' + pageSize + '&tt=' + Math.random();
    },
    request: function (pageNo, opts) {
      var url = this.url(pageNo, opts.pageSize || PAGE_SIZE);
      if (opts.jsonp) return requestJsonp(url, opts.timeout || 20000);
      return requestJson(url, {
        timeout: opts.timeout, retries: opts.retries,
        headers: { 'User-Agent': USER_AGENT, 'Referer': 'https://www.zhcw.com/kjxx/dlt/', 'Accept': 'application/json, */*' }
      });
    },
    parse: function (j) {
      if (!j || !Array.isArray(j.data)) throw new Error(j && j.message ? j.message : '中彩网接口返回格式异常');
      return { list: j.data, total: Number(j.total) || j.data.length };
    },
    toRow: zhcwToRow
  };

  var SINA = {
    id: 'sina',
    name: '新浪彩票开奖数据',
    note: '公开接口，含奖池 / 销量 / 完整奖级；GitHub Actions 可直连，仅支持增量',
    pageSize: 50,
    listUrl: function (pageNo, pageSize) {
      return SINA_API + '?format=json&__caller__=wap&__version__=1.0.0&__verno__=10000&dpc=1' +
        '&cat1=gameOpenList&lottoType=' + SINA_LOTTO_TYPE + '&paginationType=1&page=' + pageNo + '&pageSize=' + pageSize;
    },
    detailUrl: function (issue) {
      return SINA_API + '?format=json&__caller__=wap&__version__=1.0.0&__verno__=10000&dpc=1' +
        '&cat1=gameOpenInfo&lottoType=' + SINA_LOTTO_TYPE + '&issueNo=' + encodeURIComponent(issue);
    },
    request: function (pageNo, opts) {
      // 新浪接口的 ACAO 只允许 sina.com.cn，浏览器端跨域不可用；CI / Node 直连正常。
      if (isBrowser()) return Promise.reject(new Error('浏览器端受 CORS 限制，跳过新浪源'));
      return requestJson(this.listUrl(pageNo, opts.pageSize || this.pageSize), {
        timeout: opts.timeout, retries: opts.retries,
        headers: { 'Accept': 'application/json', 'User-Agent': USER_AGENT, 'Referer': 'https://lotto.sina.cn/' }
      });
    },
    parse: function (j) {
      if (!j || !j.result || !Array.isArray(j.result.data)) {
        throw new Error(j && j.result && j.result.status ? j.result.status.msg : '新浪接口返回格式异常');
      }
      var page = j.result.pagination || {};
      return { list: j.result.data, total: Number(page.totalCount) || j.result.data.length };
    },
    detail: function (issue, opts) {
      return requestJson(this.detailUrl(issue), {
        timeout: (opts && opts.timeout) || 12000,
        retries: (opts && opts.retries) == null ? 1 : opts.retries,
        headers: { 'Accept': 'application/json', 'User-Agent': USER_AGENT, 'Referer': 'https://lotto.sina.cn/' }
      }).then(function (j) {
        if (!j || !j.result || !j.result.data || !j.result.data.issueNo) throw new Error('新浪第 ' + issue + ' 期详情缺失');
        return j.result.data;
      });
    },
    // 新浪列表只含号码；奖池 / 销量 / 奖级需要逐期取详情（增量通常只有 1~3 期）。
    enrich: function (list, opts) {
      var out = [], i = 0;
      function step() {
        if (i >= list.length) return Promise.resolve(out);
        var issue = issueKey(list[i++].issueNo);
        return SINA.detail(issue, opts).then(function (d) { out.push(d); return step(); });
      }
      return step();
    },
    toRow: function (it) {
      var issue = issueKey(it.issueNo);
      if (!/^\d{5}$/.test(issue)) throw new Error('新浪期号异常：' + it.issueNo);
      var front = splitNums((it.redResults || []).join(' '));
      var back = splitNums((it.blueResults || []).join(' '));
      if (front.length !== Shared.FRONT_PICK || back.length !== Shared.BACK_PICK) {
        throw new Error('第 ' + issue + ' 期开奖号码异常：' + it.redResults + ' / ' + it.blueResults);
      }
      var prizes = [];
      (it.prizeList || []).forEach(function (p) {
        var desc = String(p && p.prizeDesc || '').trim();
        if (!desc) return;
        var name = desc.replace(/^追加/, '') + (desc.indexOf('追加') === 0 ? '(追加)' : '');
        prizes.push([name, toNum(p.prizeCount), toNum(p.prizeMoney)]);
      });
      return [issue, String(it.openTime || '').slice(0, 10), front, back, toOptional(it.poolMoney), toOptional(it.saleMoney), prizes];
    }
  };

  var ADAPTERS = { sina: SINA, sporttery: SPORTTERY, zhcw: ZHCW };
  var SOURCE_ORDER = ['sina', 'sporttery', 'zhcw'];

  // ---------- 抓取 ----------
  function fetchPage(adapter, pageNo, opts) {
    return adapter.request(pageNo, opts).then(function (j) { return adapter.parse(j); });
  }

  function fetchAll(adapter, opts) {
    var all = [], page = 1, total = null;
    function step() {
      return fetchPage(adapter, page, opts).then(function (res) {
        if (total === null) total = res.total;
        all = all.concat(res.list);
        if (opts.onProgress) opts.onProgress(all.length, total, adapter.id);
        if (res.list.length < (opts.pageSize || adapter.pageSize) || all.length >= total) {
          return { list: all, total: total };
        }
        page++;
        return new Promise(function (r) { setTimeout(r, 120); }).then(step);
      });
    }
    return step();
  }

  function fetchNew(adapter, existingSet, opts) {
    var all = [], page = 1, total = null, stopped = false;
    var maxPages = opts.maxNewPages || 5;
    function step() {
      return fetchPage(adapter, page, opts).then(function (res) {
        if (total === null) total = res.total;
        for (var i = 0; i < res.list.length; i++) {
          var it = res.list[i];
          var key = itemIssue(adapter, it);
          if (existingSet[key]) { stopped = true; break; }
          all.push(it);
        }
        if (opts.onProgress) opts.onProgress(all.length, total, adapter.id);
        if (stopped || page >= maxPages) return { list: all, total: total, stopped: stopped };
        if (res.list.length < (opts.pageSize || adapter.pageSize)) return { list: all, total: total, stopped: false };
        page++;
        return new Promise(function (r) { setTimeout(r, 120); }).then(step);
      });
    }
    return step();
  }

  function dedupe(list, adapter) {
    var seen = Object.create(null), out = [];
    list.forEach(function (it) {
      var key = itemIssue(adapter, it);
      if (seen[key]) return;
      seen[key] = true;
      out.push(it);
    });
    return out;
  }

  function sortRows(rows) {
    return rows.slice().sort(function (a, b) {
      return String(b[0]) < String(a[0]) ? -1 : String(b[0]) > String(a[0]) ? 1 : 0;
    });
  }

  function buildResult(adapter, list, existing, opts, mode, total) {
    var deduped = dedupe(list, adapter);
    var rows = deduped.map(adapter.toRow);
    rows = mode === 'full' ? rows : Shared.mergeRows(rows, existing);
    rows = sortRows(rows);
    Shared.assertRows(rows, { min: 100 });
    return {
      rows: rows,
      added: Math.max(0, rows.length - existing.length),
      source: adapter.id,
      sourceName: adapter.name,
      mode: mode,
      total: total == null ? rows.length : total
    };
  }

  // 浏览器兜底：用无头 Chromium 打开中彩网，在页面上下文里请求接口
  function fetchZhcxBrowser(opts) {
    if (isBrowser()) return Promise.reject(new Error('浏览器环境不支持无头浏览器兜底'));
    var mod;
    try { mod = require('../tools/zhcw-browser-fetch.js'); }
    catch (e) { return Promise.reject(new Error('未找到浏览器抓取模块：' + e.message)); }
    return mod.fetchZhcx({ pages: opts.browserPages || 0 }).then(function (r) {
      if (!r || !Array.isArray(r.rows) || !r.rows.length) throw new Error('浏览器抓取未返回数据');
      return { list: r.rows, total: r.total || r.rows.length };
    });
  }

  /**
   * 更新数据：按顺序尝试各数据源，返回 { rows, added, source, sourceName, mode, total }
   * @param {object} opts
   *   existingRows: 现有数据（最新在前）
   *   sources: 数据源顺序，默认 ['sina','sporttery','zhcw']
   *   full: 是否强制全量重建
   *   maxNewPages: 增量最多翻页数（默认 5）
   *   onProgress: (done,total,sourceId) => void
   *   onSourceError: (id, error) => void
   *   allowBrowser: 是否允许无头浏览器兜底
   *   browserPages: 浏览器兜底抓取页数（0 = 全部）
   *   sportteryBase: 体彩接口地址（本地服务器代理时可覆盖）
   *   jsonp: 中彩网是否走 JSONP（浏览器跨域时使用）
   */
  function update(opts) {
    opts = opts || {};
    var existing = Array.isArray(opts.existingRows) ? opts.existingRows : [];
    var order = (opts.sources && opts.sources.length ? opts.sources : SOURCE_ORDER).filter(function (id) { return ADAPTERS[id]; });
    var errors = [];
    if (opts.forceBrowser) {
      if (!opts.allowBrowser) return Promise.reject(new Error('forceBrowser 需要同时开启 allowBrowser'));
      return fetchZhcxBrowser({ browserPages: opts.browserPages || (opts.full ? 0 : 3) })
        .then(function (res) { return buildResult(ZHCW, res.list, existing, opts, opts.full || !existing.length ? 'full' : 'incremental', res.total); });
    }

    function tryOne(index) {
      if (index >= order.length) {
        if (opts.allowBrowser) return tryBrowser();
        return Promise.reject(aggregate(errors));
      }
      var adapter = ADAPTERS[order[index]];
      var ctx = {
        pageSize: opts.pageSize || adapter.pageSize,
        timeout: opts.timeout || (index === 0 ? 12000 : 15000),
        retries: opts.retries == null ? 1 : opts.retries,
        maxNewPages: opts.maxNewPages || 5,
        sportteryBase: opts.sportteryBase,
        jsonp: opts.jsonp,
        onProgress: opts.onProgress
      };

      // 先探测一张，快速跳过不可用源
      return fetchPage(adapter, 1, { pageSize: 2, timeout: ctx.timeout, retries: 0, sportteryBase: ctx.sportteryBase, jsonp: ctx.jsonp })
        .then(function (probe) {
          // 新浪只提供增量详情；全量重建或空库交给官网 / 中彩网。
          if (adapter.id === 'sina' && (opts.full || !existing.length)) {
            throw new Error('新浪源只用于增量更新，全量重建请使用官网或中彩网');
          }
          var existingSet = Object.create(null);
          var latest = itemIssue(adapter, probe.list[0]);
          existing.forEach(function (r) { existingSet[String(r[0])] = true; });

          if (!opts.full && existing.length && existingSet[latest]) {
            return { rows: existing, added: 0, source: adapter.id, sourceName: adapter.name, mode: 'none', total: probe.total };
          }

          if (!opts.full && existing.length) {
            return fetchNew(adapter, existingSet, ctx).then(function (res) {
              if (!res.list.length) {
                return { rows: existing, added: 0, source: adapter.id, sourceName: adapter.name, mode: 'none', total: res.total };
              }
              // 总期数明显多于「本地 + 去重后的新增」→ 中间缺期，触发全量重建。
              // 中彩网分页边界会重复返回同一期（total 比唯一期数多几条），因此留 5 期容差。
              var fresh = dedupe(res.list, adapter);
              var gap = res.total != null && res.total > existing.length + fresh.length + 5;
              if (res.stopped && gap) {
                if (adapter.id === 'sina') throw new Error('新浪源检测到期号缺口，改用其他数据源全量重建');
                return fetchAll(adapter, ctx).then(function (all) {
                  return buildResult(adapter, all.list, existing, opts, 'full', all.total);
                });
              }
              return Promise.resolve(adapter.enrich ? adapter.enrich(fresh, ctx) : fresh).then(function (enriched) {
                return buildResult(adapter, enriched, existing, opts, 'incremental', res.total);
              });
            });
          }

          return fetchAll(adapter, ctx).then(function (all) {
            return buildResult(adapter, all.list, existing, opts, 'full', all.total);
          });
        })
        .catch(function (e) {
          errors.push({ id: adapter.id, name: adapter.name, message: e.message });
          if (opts.onSourceError) { try { opts.onSourceError(adapter.id, e); } catch (e2) { /* 忽略回调异常 */ } }
          return tryOne(index + 1);
        });
    }

    function tryBrowser() {
      if (!errors.some(function (e) { return e.id === 'zhcw'; })) {
        // 浏览器兜底本质上仍是中彩网数据，前面已成功的话不会走到这里
      }
      return fetchZhcxBrowser({ browserPages: opts.browserPages || (opts.full ? 0 : 3) })
        .then(function (res) {
          return buildResult(ZHCW, res.list, existing, opts, opts.full || !existing.length ? 'full' : 'incremental', res.total);
        })
        .catch(function (e) {
          errors.push({ id: 'browser', name: '无头浏览器抓取', message: e.message });
          throw aggregate(errors);
        });
    }

    return tryOne(0);
  }

  function aggregate(errors) {
    var detail = errors.map(function (e) { return e.name + '：' + e.message; }).join('；');
    var err = new Error('所有数据源均不可用' + (detail ? '（' + detail + '）' : ''));
    err.details = errors;
    return err;
  }

  // 在线连续性核验：抓可用源近期期号集合与本地快照差集；
  // 全部源不可用时返回 online:false，由页面退回本地规则判断。
  function verifyContinuity(existingRows, opts) {
    opts = opts || {};
    var order = (opts.sources && opts.sources.length ? opts.sources : SOURCE_ORDER)
      .filter(function (id) { return ADAPTERS[id]; });
    var errors = [];

    function issuesOf(adapter, list) {
      return list.map(function (it) { return itemIssue(adapter, it); }).filter(Boolean);
    }

    function tryOne(index) {
      if (index >= order.length) {
        return Promise.resolve({
          online: false,
          reason: errors.length ? errors.map(function (e) { return e.name + '：' + e.message; }).join('；') : '在线源不可用'
        });
      }
      var adapter = ADAPTERS[order[index]];
      var ctx = {
        pageSize: opts.pageSize || adapter.pageSize,
        timeout: opts.timeout || 12000, retries: 0,
        jsonp: opts.jsonp, sportteryBase: opts.sportteryBase
      };
      return fetchPage(adapter, 1, ctx).then(function (res) {
        var onlineIssues = issuesOf(adapter, res.list);
        var diff = Shared.diffIssueSets(existingRows, onlineIssues);
        return {
          online: true, sourceId: adapter.id, sourceName: adapter.name,
          totalLocal: (existingRows || []).length, totalOnline: res.total || onlineIssues.length,
          checkedAt: Date.now(), missing: diff.missing, extra: diff.extra
        };
      }).catch(function (e) {
        errors.push({ id: adapter.id, name: adapter.name, message: e.message });
        return tryOne(index + 1);
      });
    }
    return tryOne(0);
  }

  // 数据源健康检查（用于「数据诊所」与 CI 日志）
  function health(opts) {
    opts = opts || {};
    // 新浪源只支持 Node 直连（浏览器受 ACAO 限制），数据诊所里不展示它。
    var ids = SOURCE_ORDER.filter(function (id) { return !(isBrowser() && id === 'sina'); });
    var tasks = ids.map(function (id) {
      var adapter = ADAPTERS[id];
      var t0 = Date.now();
      return fetchPage(adapter, 1, { pageSize: 2, timeout: opts.timeout || 8000, retries: 0, sportteryBase: opts.sportteryBase, jsonp: opts.jsonp })
        .then(function (res) {
          var first = res.list[0];
          var issue = itemIssue(adapter, first);
          return { id: id, name: adapter.name, ok: true, latency: Date.now() - t0, latest: issue, total: res.total };
        })
        .catch(function (e) {
          return { id: id, name: adapter.name, ok: false, latency: Date.now() - t0, error: e.message };
        });
    });
    return Promise.all(tasks);
  }

  return {
    SPORTTERY_API: SPORTTERY_API,
    ZHCW_API: ZHCW_API,
    SOURCE_ORDER: SOURCE_ORDER,
    ADAPTERS: ADAPTERS,
    update: update,
    health: health,
    verifyContinuity: verifyContinuity,
    fetchAll: fetchAll,
    fetchNew: fetchNew,
    fetchZhcxBrowser: fetchZhcxBrowser,
    zhcwToRow: zhcwToRow,
    dedupe: dedupe,
    sortRows: sortRows
  };
});
