/*
 * SsqSources — 双色球开奖数据源适配层（浏览器 / Node 共用，零依赖）
 *
 * 为什么单独抽出这一层：
 *   1) 页面「在线更新」不能只读同源 ssq-data.js，否则 GitHub Pages 会一直等到
 *      Action 跑完才看到新开奖；应像大乐透一样先请求公开开奖接口，仓库只做兜底。
 *   2) 中国福彩官网接口不返回 CORS 头，GitHub Pages 浏览器不能直读；
 *      本地服务器模式通过 /ssq-api 代理官网，Pages 模式使用支持 JSONP 的新浪彩票接口。
 *   3) 两种来源字段不同，需要统一成 ssq-data.js 的紧凑行格式并做校验。
 *
 * 数据源：
 *   - cwl：中国福利彩票官网（官方；本地服务器代理 / Node 可用）
 *   - sina：新浪彩票公开接口（支持 JSONP，供 Pages 浏览器跨域读取）
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./ssq-shared.js'));
  else root.SsqSources = factory(root.SsqShared);
})(typeof self !== 'undefined' ? self : this, function (Shared) {
  'use strict';

  var CWL_API = 'https://www.cwl.gov.cn/cwl_admin/front/cwlkj/search/kjxx/findDrawNotice';
  var SINA_API = 'https://mix.lottery.sina.com.cn/gateway/index/entry';
  var SINA_LOTTO_TYPE = 101;          // 新浪彩票彩种编号：双色球
  var PAGE_SIZE = 100;
  var DEFAULT_TIMEOUT = 15000;
  var USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36';
  var PRIZE_NAME = {
    1: '一等奖', 2: '二等奖', 3: '三等奖',
    4: '四等奖', 5: '五等奖', 6: '六等奖'
  };

  // ---------- 小工具 ----------
  function isBrowser() { return typeof window !== 'undefined' && typeof document !== 'undefined'; }
  function toNum(v) {
    var n = Number(String(v == null ? '' : v).replace(/,/g, ''));
    return Number.isFinite(n) && n > 0 ? n : 0;
  }
  function toOptional(v) {
    if (v == null || String(v).trim() === '' || String(v).trim() === '---') return null;
    var n = Number(String(v).replace(/,/g, ''));
    return Number.isFinite(n) && n >= 0 ? n : null;
  }
  function issueKey(v) { return String(v == null ? '' : v).trim(); }
  function splitNums(v) {
    return String(v == null ? '' : v).trim().split(/[\s,，]+/).filter(Boolean).map(Number);
  }
  function dateOnly(v) {
    var s = String(v == null ? '' : v).trim();
    var m = s.match(/\d{4}-\d{2}-\d{2}/);
    return m ? m[0] : s.slice(0, 10);
  }
  function delay(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function httpError(res, body) {
    var snippet = String(body || '').replace(/\s+/g, ' ').slice(0, 80);
    return new Error('HTTP ' + res.status + (snippet ? '：' + snippet : ''));
  }

  // ---------- HTTP / JSONP ----------
  function requestJson(url, opts) {
    opts = opts || {};
    var timeout = opts.timeout || DEFAULT_TIMEOUT;
    var retries = opts.retries == null ? 1 : opts.retries;
    var lastErr = null;

    function once() {
      var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, timeout) : null;
      return fetch(url, {
        cache: 'no-store',
        headers: opts.headers || { 'Accept': 'application/json, text/javascript, */*; q=0.01' },
        signal: ctrl ? ctrl.signal : undefined
      }).then(function (res) {
        return res.text().then(function (text) {
          if (!res.ok) throw httpError(res, text);
          var trimmed = String(text).trim();
          if (!trimmed) throw new Error('接口返回空内容');
          if (trimmed.charAt(0) === '<') throw new Error('接口返回 HTML（可能被 WAF 拦截）');
          try { return JSON.parse(trimmed); }
          catch (e) { throw new Error('接口返回的不是合法 JSON'); }
        });
      }).finally(function () { if (timer) clearTimeout(timer); });
    }

    function run(attempt) {
      return once().catch(function (e) {
        lastErr = e;
        if (attempt >= retries) throw lastErr;
        return delay(600 * (attempt + 1)).then(function () { return run(attempt + 1); });
      });
    }
    return run(0);
  }

  // JSONP：新浪彩票接口支持 callback 参数，浏览器 / file:// 都可跨域读取。
  function requestJsonp(url, timeout) {
    return new Promise(function (resolve, reject) {
      var cb = '__ssq_jsonp_' + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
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
      script.onerror = function () { if (done) return; cleanup(); reject(new Error('JSONP 请求失败（可能被网络或 WAF 拦截）')); };
      script.src = url + (url.indexOf('?') < 0 ? '?' : '&') + 'callback=' + cb;
      document.head.appendChild(script);
    });
  }

  // ---------- 中国福彩官网 ----------
  // 官网字段：code / date / red / blue / sales / poolmoney / prizegrades[]
  // 双色球特别奖在 z2add + m2add，六等奖翻番奖在 zj6 + mj6。
  function cwlToRow(it) {
    if (!it) throw new Error('福彩官网记录为空');
    var issue = issueKey(it.code);
    if (!/^\d{7}$/.test(issue)) throw new Error('福彩官网期号异常：' + it.code);
    var red = splitNums(it.red);
    var blue = splitNums(it.blue);
    if (red.length !== Shared.FRONT_PICK || blue.length !== Shared.BACK_PICK) {
      throw new Error('第 ' + issue + ' 期开奖号码异常：' + it.red + ' / ' + it.blue);
    }
    var prizes = [];
    (it.prizegrades || []).forEach(function (g) {
      var type = Number(g && g.type);
      var name = PRIZE_NAME[type];
      if (!name) return;
      if (g.typenum === '' || g.typenum == null || g.typemoney === '' || g.typemoney == null) return;
      prizes.push([name, toNum(g.typenum), toNum(g.typemoney)]);
      // 保持与 ssq-data.js / 官方公告一致的奖级顺序：二等奖特别奖紧跟二等奖。
      if (type === 2 && it.z2add !== '' && it.z2add != null &&
        it.m2add !== '' && it.m2add != null && toNum(it.z2add) > 0) {
        prizes.push(['二等奖特别奖', toNum(it.z2add), toNum(it.m2add)]);
      }
      // 六等奖翻番奖紧跟六等奖。
      if (type === 6 && it.zj6 !== '' && it.zj6 != null &&
        it.mj6 !== '' && it.mj6 != null && toNum(it.zj6) > 0) {
        prizes.push(['六等奖翻番奖', toNum(it.zj6), toNum(it.mj6)]);
      }
    });
    return [issue, dateOnly(it.date), red, blue, toOptional(it.poolmoney), toOptional(it.sales), prizes];
  }

  var CWL = {
    id: 'cwl',
    name: '中国福彩官网',
    note: '官方接口，字段最全；浏览器跨域受限，本地服务器模式走 /ssq-api 代理',
    pageSize: PAGE_SIZE,
    paged: false,
    request: function (pageNo, opts) {
      opts = opts || {};
      if (isBrowser() && !opts.cwlBase) {
        return Promise.reject(new Error('福彩官网接口未开放浏览器跨域，已切换公开数据源'));
      }
      var base = opts.cwlBase || CWL_API;
      var url = base + (base.indexOf('?') < 0 ? '?' : '&') + 'name=ssq&issueCount=' + (opts.pageSize || PAGE_SIZE);
      var headers = { 'Accept': 'application/json, text/javascript, */*; q=0.01' };
      if (!isBrowser()) {
        headers['User-Agent'] = USER_AGENT;
        headers['Referer'] = 'https://www.cwl.gov.cn/';
      }
      return requestJson(url, { timeout: opts.timeout, retries: opts.retries, headers: headers });
    },
    parse: function (j) {
      if (!j || Number(j.state) !== 0 || !Array.isArray(j.result)) {
        throw new Error(j && j.message ? j.message : '福彩官网接口返回格式异常');
      }
      // 官网接口不返回总期数；用 null 表示「最近 N 期」，避免数据诊所误报只有 100 期。
      return { list: j.result, total: Number(j.total) || null };
    },
    toRow: cwlToRow
  };

  // ---------- 新浪彩票 ----------
  var SINA = {
    id: 'sina',
    name: '新浪彩票',
    note: '公开接口，支持 JSONP；含奖池 / 销量 / 完整奖级，适合 Pages 浏览器',
    pageSize: PAGE_SIZE,
    paged: true,
    listUrl: function (pageNo, pageSize) {
      return SINA_API + '?format=json&__caller__=wap&__version__=1.0.0&__verno__=10000&dpc=1' +
        '&cat1=gameOpenList&lottoType=' + SINA_LOTTO_TYPE +
        '&paginationType=1&page=' + pageNo + '&pageSize=' + pageSize;
    },
    detailUrl: function (issue) {
      return SINA_API + '?format=json&__caller__=wap&__version__=1.0.0&__verno__=10000&dpc=1' +
        '&cat1=gameOpenInfo&lottoType=' + SINA_LOTTO_TYPE + '&issueNo=' + encodeURIComponent(issue);
    },
    request: function (pageNo, opts) {
      opts = opts || {};
      var url = this.listUrl(pageNo, opts.pageSize || PAGE_SIZE);
      if (isBrowser() || opts.jsonp) return requestJsonp(url, opts.timeout || 20000);
      return requestJson(url, {
        timeout: opts.timeout,
        retries: opts.retries,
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
      opts = opts || {};
      var url = this.detailUrl(issue);
      var p = (isBrowser() || opts.jsonp)
        ? requestJsonp(url, opts.timeout || 16000)
        : requestJson(url, {
          timeout: opts.timeout || 12000,
          retries: opts.retries == null ? 1 : opts.retries,
          headers: { 'Accept': 'application/json', 'User-Agent': USER_AGENT, 'Referer': 'https://lotto.sina.cn/' }
        });
      return p.then(function (j) {
        if (!j || !j.result || !j.result.data || !j.result.data.issueNo) {
          throw new Error('新浪第 ' + issue + ' 期详情缺失');
        }
        return j.result.data;
      });
    },
    // 列表只有号码；奖池、销量、奖级需逐期补详情（增量通常只有 1~3 期）。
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
      if (!it) throw new Error('新浪彩票记录为空');
      var issue = issueKey(it.issueNo);
      if (!/^\d{7}$/.test(issue)) throw new Error('新浪期号异常：' + it.issueNo);
      var red = splitNums((it.redResults || []).join(' '));
      var blue = splitNums((it.blueResults || []).join(' '));
      if (red.length !== Shared.FRONT_PICK || blue.length !== Shared.BACK_PICK) {
        throw new Error('第 ' + issue + ' 期开奖号码异常：' + it.redResults + ' / ' + it.blueResults);
      }
      var prizes = [];
      (it.prizeList || []).forEach(function (p) {
        var name = String((p && p.prizeDesc) || '').trim();
        if (!name) return;
        prizes.push([name, toNum(p.prizeCount), toNum(p.prizeMoney)]);
      });
      return [issue, dateOnly(it.openTime), red, blue, toOptional(it.poolMoney), toOptional(it.saleMoney), prizes];
    }
  };

  var ADAPTERS = { cwl: CWL, sina: SINA };

  // ---------- 增量 / 全量合并 ----------
  function dedupe(list, adapter) {
    var seen = Object.create(null), out = [];
    list.forEach(function (it) {
      var key = adapter.id === 'cwl' ? issueKey(it.code) : issueKey(it.issueNo);
      if (!key || seen[key]) return;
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

  function fetchNew(adapter, existingSet, opts) {
    var all = [], stopped = false, page = 1, total = null;
    var pageSize = opts.pageSize || adapter.pageSize;
    var maxPages = adapter.paged === false ? 1 : (opts.maxNewPages || 4);
    function step() {
      return adapter.request(page, opts).then(function (res) {
        var parsed = adapter.parse(res);
        if (!parsed.list.length) { stopped = true; return { list: all, total: total, stopped: stopped }; }
        if (total === null) total = parsed.total;
        for (var i = 0; i < parsed.list.length; i++) {
          var it = parsed.list[i];
          var key = adapter.id === 'cwl' ? issueKey(it.code) : issueKey(it.issueNo);
          if (existingSet[key]) { stopped = true; break; }
          all.push(it);
        }
        if (stopped || page >= maxPages || parsed.list.length < pageSize) {
          return { list: all, total: total, stopped: stopped };
        }
        page++;
        return delay(120).then(step);
      });
    }
    return step();
  }

  function buildResult(adapter, list, existing, opts, mode, total) {
    var fresh = dedupe(list, adapter);
    var rows = fresh.map(adapter.toRow);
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

  /**
   * 在线更新：按顺序尝试数据源，返回 { rows, added, source, sourceName, mode, total }
   * @param {object} opts
   *   existingRows: 当前数据（最新在前）
   *   sources: 数据源顺序；本地默认 ['cwl','sina']，Pages 默认 ['sina']
   *   cwlBase: 本地 /ssq-api 代理地址
   *   jsonp: 浏览器 / file:// 使用 JSONP
   *   maxNewPages: 增量最多翻页数（默认 4）
   *   onProgress: (done,total,sourceId) => void
   *   onSourceError: (id,error) => void
   */
  function update(opts) {
    opts = opts || {};
    var existing = Array.isArray(opts.existingRows) ? opts.existingRows : [];
    var defaultOrder = (isBrowser() && !opts.cwlBase) ? ['sina'] : ['cwl', 'sina'];
    var order = (opts.sources && opts.sources.length ? opts.sources : defaultOrder)
      .filter(function (id) { return ADAPTERS[id]; });
    var errors = [];
    var existingSet = Object.create(null);
    existing.forEach(function (r) { existingSet[String(r[0])] = true; });

    function tryOne(index) {
      if (index >= order.length) {
        var detail = errors.map(function (e) { return e.name + '：' + e.message; }).join('；');
        var err = new Error('所有数据源均不可用' + (detail ? '（' + detail + '）' : ''));
        err.details = errors;
        throw err;
      }
      var adapter = ADAPTERS[order[index]];
      var ctx = {
        pageSize: opts.pageSize || adapter.pageSize,
        timeout: opts.timeout || (index === 0 ? 12000 : 15000),
        retries: opts.retries == null ? 1 : opts.retries,
        maxNewPages: opts.maxNewPages || 4,
        cwlBase: opts.cwlBase,
        jsonp: opts.jsonp,
        onProgress: opts.onProgress
      };

      // 先探测一张，快速跳过不可用源。
      return adapter.request(1, Object.assign({}, ctx, { pageSize: 2 })).then(function (probeRes) {
        var probe = adapter.parse(probeRes);
        if (!probe.list.length) throw new Error('接口没有返回开奖记录');
        var latest = adapter.id === 'cwl' ? issueKey(probe.list[0].code) : issueKey(probe.list[0].issueNo);
        if (!opts.full && existing.length && existingSet[latest]) {
          return { rows: existing, added: 0, source: adapter.id, sourceName: adapter.name, mode: 'none', total: probe.total };
        }
        if (!opts.full && existing.length) {
          return fetchNew(adapter, existingSet, ctx).then(function (res) {
            if (!res.list.length) {
              return { rows: existing, added: 0, source: adapter.id, sourceName: adapter.name, mode: 'none', total: res.total };
            }
            var enrich = adapter.enrich ? adapter.enrich(res.list, ctx) : Promise.resolve(res.list);
            return enrich.then(function (enriched) {
              return buildResult(adapter, enriched, existing, opts, 'incremental', res.total);
            });
          });
        }
        // 空库 / 全量：新浪全量需要大量详情请求，这里只取第一页；
        // 页面实际总是带着 ssq-data.js 的历史数据运行，不会走这个分支。
        return adapter.request(1, ctx).then(function (res) {
          var parsed = adapter.parse(res);
          var enrich = adapter.enrich ? adapter.enrich(parsed.list, ctx) : Promise.resolve(parsed.list);
          return enrich.then(function (enriched) {
            return buildResult(adapter, enriched, existing, opts, 'full', parsed.total);
          });
        });
      }).catch(function (e) {
        errors.push({ id: adapter.id, name: adapter.name, message: e.message });
        if (opts.onSourceError) { try { opts.onSourceError(adapter.id, e); } catch (e2) { /* 忽略回调异常 */ } }
        return tryOne(index + 1);
      });
    }

    return tryOne(0);
  }

  // 在线连续性核验：抓可用源近期期号集合与本地快照差集；
  // 全部源不可用时返回 online:false，由页面退回本地规则判断。
  function verifyContinuity(existingRows, opts) {
    opts = opts || {};
    var defaultOrder = (isBrowser() && !opts.cwlBase) ? ['sina'] : ['cwl', 'sina'];
    var order = (opts.sources && opts.sources.length ? opts.sources : defaultOrder)
      .filter(function (id) { return ADAPTERS[id]; });
    var errors = [];

    function issuesOf(adapter, list) {
      return list.map(function (it) {
        return adapter.id === 'cwl' ? issueKey(it.code) : issueKey(it.issueNo);
      }).filter(Boolean);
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
        cwlBase: opts.cwlBase, jsonp: opts.jsonp
      };
      return adapter.request(1, ctx).then(function (res) {
        var parsed = adapter.parse(res);
        var onlineIssues = issuesOf(adapter, parsed.list);
        var diff = Shared.diffIssueSets(existingRows, onlineIssues);
        return {
          online: true, sourceId: adapter.id, sourceName: adapter.name,
          totalLocal: (existingRows || []).length, totalOnline: parsed.total || onlineIssues.length,
          checkedAt: Date.now(), missing: diff.missing, extra: diff.extra
        };
      }).catch(function (e) {
        errors.push({ id: adapter.id, name: adapter.name, message: e.message });
        return tryOne(index + 1);
      });
    }
    return tryOne(0);
  }

  // 数据诊所：并行检测各源是否可用，返回最新期号与耗时。
  function health(opts) {
    opts = opts || {};
    var defaultOrder = (isBrowser() && !opts.cwlBase) ? ['sina'] : ['cwl', 'sina'];
    var ids = opts.sources || defaultOrder;
    var tasks = ids.filter(function (id) { return ADAPTERS[id]; }).map(function (id) {
      var adapter = ADAPTERS[id];
      var t0 = Date.now();
      return adapter.request(1, {
        pageSize: 2, timeout: opts.timeout || 8000, retries: 0,
        cwlBase: opts.cwlBase, jsonp: opts.jsonp
      }).then(function (res) {
        var parsed = adapter.parse(res);
        var first = parsed.list[0] || {};
        var latest = adapter.id === 'cwl' ? issueKey(first.code) : issueKey(first.issueNo);
        return { id: id, name: adapter.name, ok: true, latency: Date.now() - t0, latest: latest, total: parsed.total };
      }).catch(function (e) {
        return { id: id, name: adapter.name, ok: false, latency: Date.now() - t0, error: e.message };
      });
    });
    return Promise.all(tasks);
  }

  return {
    CWL_API: CWL_API,
    SINA_API: SINA_API,
    ADAPTERS: ADAPTERS,
    update: update,
    health: health,
    verifyContinuity: verifyContinuity,
    cwlToRow: cwlToRow,
    dedupe: dedupe,
    sortRows: sortRows
  };
});
