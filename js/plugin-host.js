/*
 * PluginHost —— 静态应用内的插件宿主内核（浏览器 / Node 共用，零依赖）
 *
 * 阶段 6（v3.0.0）把「插件清单」升级为真正的宿主：
 *   - 服务容器：插件只能获取自己声明依赖的服务（services），满足依赖注入边界
 *   - 权限网关：data.read / ui.render / experiment.run / config.* / share.export
 *   - 生命周期：define → start(setup + bind) → render → setEnabled 动态启停
 *   - 渲染调度：按依赖拓扑顺序调用每个已启用插件的 render，单独计时
 *   - 错误边界：单个插件的 setup / bind / render 抛错只影响自己，并记录到运行时统计
 *   - 运行时启停：停用插件后给其面板加占位（CSS 伪元素），重新启用时恢复并重渲染
 *   - 受控扩展：不执行任何远程或 eval 的第三方脚本，插件定义必须在本页静态脚本内
 *
 * 元信息与依赖 / 版本 / 权限合法性仍由 FeatureRegistry 负责校验，本模块只负责任务调度。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PluginHost = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var GRANTABLE = ['data.read', 'experiment.run', 'ui.render', 'config.read', 'config.write', 'share.export'];

  function createHost(options) {
    options = options || {};
    var registry = options.registry;
    if (!registry || typeof registry.register !== 'function') {
      throw new Error('PluginHost 需要 FeatureRegistry 实例');
    }
    var granted = (options.permissions || GRANTABLE).slice();
    var apiBase = options.api || {};
    var storage = options.storage || null;
    var services = {};
    var defs = {};
    var runtime = {};
    var disabled = {};
    var started = false;
    var listeners = {};

    (options.disabled || []).forEach(function (id) { disabled[id] = true; });

    function emit(type, payload) {
      (listeners[type] || []).slice().forEach(function (fn) {
        try { fn(payload); } catch (e) { /* 监听器异常不影响宿主 */ }
      });
      if (registry.emit) {
        try { registry.emit(type, payload); } catch (e) { /* 忽略 */ }
      }
    }

    function on(type, fn) {
      if (typeof fn !== 'function') throw new Error('监听器必须是函数');
      (listeners[type] = listeners[type] || []).push(fn);
      return function () {
        listeners[type] = (listeners[type] || []).filter(function (x) { return x !== fn; });
      };
    }

    function persist() {
      if (!storage || typeof storage.set !== 'function') return;
      try {
        storage.set(Object.keys(disabled).filter(function (id) { return disabled[id]; }));
      } catch (e) { /* 存储不可用时只影响持久化，不影响当前页面 */ }
    }

    function order() {
      return registry.resolveOrder();
    }

    function surfaceEls(def) {
      var out = [];
      (def.surfaces || []).forEach(function (id) {
        var el = (typeof document !== 'undefined' && document.getElementById) ? document.getElementById(id) : null;
        if (el) out.push(el);
      });
      return out;
    }

    function markSurfaceError(def, msg) {
      surfaceEls(def).forEach(function (el) {
        if (el.classList) el.classList.add('plugin-render-error');
        if (el.setAttribute) el.setAttribute('data-plugin-error', (def.name || def.id) + '渲染出错：' + msg);
      });
    }

    function clearSurfaceError(def) {
      surfaceEls(def).forEach(function (el) {
        if (el.classList) el.classList.remove('plugin-render-error');
        if (el.removeAttribute) el.removeAttribute('data-plugin-error');
      });
    }

    function markSurfaceDisabled(def) {
      surfaceEls(def).forEach(function (el) {
        if (el.classList) el.classList.add('plugin-disabled');
        if (el.setAttribute) el.setAttribute('data-plugin-disabled', def.name || def.id);
      });
    }

    function clearSurfaceDisabled(def) {
      surfaceEls(def).forEach(function (el) {
        if (el.classList) el.classList.remove('plugin-disabled');
        if (el.removeAttribute) el.removeAttribute('data-plugin-disabled');
      });
    }

    function define(def) {
      if (!def || !def.id) throw new Error('插件定义缺少 id');
      if (defs[def.id]) throw new Error('插件 id 已存在：' + def.id);
      if (def.render != null && typeof def.render !== 'function') throw new Error('插件 render 必须是函数：' + def.id);
      if (def.bind != null && typeof def.bind !== 'function') throw new Error('插件 bind 必须是函数：' + def.id);
      if (def.setup != null && typeof def.setup !== 'function') throw new Error('插件 setup 必须是函数：' + def.id);
      if (def.surfaces != null && !Array.isArray(def.surfaces)) throw new Error('插件 surfaces 必须是数组：' + def.id);
      if (def.services != null && !Array.isArray(def.services)) throw new Error('插件 services 必须是数组：' + def.id);

      var meta = {
        id: def.id,
        name: def.name,
        category: def.category,
        version: def.version,
        description: def.description || '',
        permissions: (def.permissions || []).slice(),
        requires: def.requires || {},
        optional: def.optional || {},
        routes: def.routes || [],
        configDefaults: def.configDefaults || {},
        surfaces: (def.surfaces || []).slice(),
        services: (def.services || []).slice(),
        provides: (def.provides || []).slice()
      };
      registry.register(meta);
      defs[def.id] = def;
      runtime[def.id] = {
        state: disabled[def.id] ? 'disabled' : 'registered',
        ctx: null,
        setupDone: false,
        bindDone: false,
        setupCleanup: null,
        unbind: null,
        renderCount: 0,
        errorCount: 0,
        lastRenderMs: 0,
        lastError: null
      };
      emit('plugin.defined', { id: def.id });
      return def.id;
    }

    function provide(name, value) {
      if (!name) throw new Error('服务名不能为空');
      services[name] = value;
      return value;
    }

    function buildContext(id) {
      var entry = registry.getPlugin(id);
      var def = defs[id];

      function requirePermission(perm) {
        if (granted.indexOf(perm) < 0 || (entry.def.permissions || []).indexOf(perm) < 0) {
          throw new Error('插件 ' + id + ' 未获得权限：' + perm);
        }
        return true;
      }

      function getService(name) {
        if ((def.services || []).indexOf(name) < 0) {
          throw new Error('插件 ' + id + ' 未声明服务依赖：' + name);
        }
        if (!Object.prototype.hasOwnProperty.call(services, name)) {
          throw new Error('宿主服务不存在：' + name);
        }
        return services[name];
      }

      var svc = {};
      (def.services || []).forEach(function (name) { svc[name] = getService(name); });

      var api = {
        getState: function () { requirePermission('data.read'); return apiBase.state ? apiBase.state() : null; },
        getStats: function () { requirePermission('data.read'); return apiBase.stats ? apiBase.stats() : null; },
        getAllStats: function () { requirePermission('data.read'); return apiBase.allStats ? apiBase.allStats() : null; },
        getCore: function () { requirePermission('data.read'); return apiBase.core ? apiBase.core() : null; },
        getShared: function () { return apiBase.shared ? apiBase.shared() : null; },
        getCharts: function () { requirePermission('ui.render'); return apiBase.charts ? apiBase.charts() : null; },
        toast: function (msg, ok, action) {
          requirePermission('ui.render');
          if (apiBase.toast) apiBase.toast(msg, ok, action);
        },
        getConfig: function (key) { requirePermission('config.read'); return entry.config ? entry.config[key] : undefined; }
      };

      var ctx = {
        id: id,
        api: api,
        services: svc,
        require: requirePermission,
        service: getService,
        emit: function (type, payload) {
          emit(type, Object.assign({ pluginId: id }, payload || {}));
        },
        on: on
      };
      Object.defineProperty(ctx, 'config', {
        enumerable: true,
        get: function () { return entry.config || {}; }
      });
      return ctx;
    }

    function start() {
      if (started) return { ok: true, order: order(), failed: [] };
      var list = order();
      var failed = [];
      list.forEach(function (id) {
        var def = defs[id];
        var rt = runtime[id];
        if (!def || !rt) return;
        rt.ctx = buildContext(id);
        if (disabled[id]) { rt.state = 'disabled'; markSurfaceDisabled(def); return; }
        try {
          if (typeof def.setup === 'function') {
            var sr = def.setup(rt.ctx);
            if (typeof sr === 'function') rt.setupCleanup = sr;
            rt.setupDone = true;
          }
          if (typeof def.bind === 'function') {
            var ub = def.bind(rt.ctx);
            if (typeof ub === 'function') rt.unbind = ub;
            rt.bindDone = true;
          }
          rt.state = 'active';
        } catch (e) {
          rt.state = 'error';
          rt.errorCount += 1;
          rt.lastError = String((e && e.message) || e);
          failed.push({ id: id, phase: 'setup', error: rt.lastError });
          markSurfaceError(def, rt.lastError);
          emit('plugin.error', { id: id, error: rt.lastError });
        }
      });
      started = true;
      emit('host.started', { order: list });
      return { ok: failed.length === 0, order: list, failed: failed };
    }

    function isStarted() { return started; }

    function renderPlugin(id) {
      var def = defs[id];
      var rt = runtime[id];
      if (!def || !rt) return { ok: false, error: '未知插件：' + id };
      if (rt.state !== 'active') return { ok: true, skipped: true, state: rt.state };
      if (typeof def.render !== 'function') return { ok: true, skipped: true };
      if (!rt.ctx) rt.ctx = buildContext(id);
      var t0 = Date.now();
      try {
        def.render(rt.ctx);
        rt.renderCount += 1;
        rt.lastRenderMs = Date.now() - t0;
        rt.lastError = null;
        clearSurfaceError(def);
        return { ok: true, ms: rt.lastRenderMs };
      } catch (e) {
        rt.errorCount += 1;
        rt.lastError = String((e && e.message) || e);
        rt.lastRenderMs = Date.now() - t0;
        markSurfaceError(def, rt.lastError);
        emit('plugin.render.error', { id: id, error: rt.lastError });
        return { ok: false, error: rt.lastError, ms: rt.lastRenderMs };
      }
    }

    function renderAll() {
      if (!started) return { ok: false, reason: '宿主尚未启动', failed: [] };
      var failed = [];
      var count = 0;
      var totalMs = 0;
      var rendered = [];
      order().forEach(function (id) {
        var rt = runtime[id];
        if (!rt || rt.state !== 'active') return;
        var r = renderPlugin(id);
        count += 1;
        totalMs += r.ms || 0;
        rendered.push(id);
        if (!r.ok && !r.skipped) failed.push({ id: id, error: r.error });
      });
      emit('host.rendered', { count: count, totalMs: totalMs, failed: failed, rendered: rendered });
      return { ok: failed.length === 0, count: count, totalMs: totalMs, failed: failed };
    }

    function dependentsOf(id) {
      return order().filter(function (other) {
        if (other === id) return false;
        var d = defs[other];
        if (!d) return false;
        var requires = d.requires || {};
        if (!Object.prototype.hasOwnProperty.call(requires, id)) return false;
        return !disabled[other] && runtime[other].state === 'active';
      });
    }

    function setEnabled(id, enabled) {
      var def = defs[id];
      var rt = runtime[id];
      if (!def || !rt) return { ok: false, reason: '插件不存在：' + id };

      if (enabled) {
        if (!disabled[id] && rt.state === 'active') return { ok: true, noop: true };
        var reqs = Object.keys(def.requires || {});
        var missing = reqs.filter(function (dep) {
          return disabled[dep] || runtime[dep].state !== 'active';
        });
        if (missing.length) {
          return { ok: false, reason: '依赖插件未启用：' + missing.join('、'), missing: missing.slice() };
        }
        disabled[id] = false;
        clearSurfaceDisabled(def);
        clearSurfaceError(def);
        try {
          if (!rt.ctx) rt.ctx = buildContext(id);
          if (typeof def.setup === 'function' && !rt.setupDone) {
            var sr = def.setup(rt.ctx);
            if (typeof sr === 'function') rt.setupCleanup = sr;
            rt.setupDone = true;
          }
          // 事件监听仍挂在原 DOM 上（停用只隐藏面板），仅在从未绑定或已显式解绑时才重新 bind，
          // 避免「停用 → 启用」多次后同一事件被重复触发。
          if (typeof def.bind === 'function' && !rt.bindDone) {
            var ub = def.bind(rt.ctx);
            if (typeof ub === 'function') rt.unbind = ub;
            rt.bindDone = true;
          }
          rt.state = 'active';
          rt.lastError = null;
          var rr = renderPlugin(id);
          persist();
          emit('plugin.enabled', { id: id });
          return { ok: true, render: rr };
        } catch (e) {
          rt.state = 'error';
          rt.errorCount += 1;
          rt.lastError = String((e && e.message) || e);
          markSurfaceError(def, rt.lastError);
          return { ok: false, reason: rt.lastError };
        }
      }

      if (disabled[id]) return { ok: true, noop: true };
      var deps = dependentsOf(id);
      if (deps.length) {
        // 面向用户展示插件中文名（附 id 便于排查），避免只看到 experiment-lab 这类内部标识
        var depLabels = deps.map(function (depId) {
          var d = defs[depId];
          return d && d.name ? d.name + '（' + depId + '）' : depId;
        });
        return { ok: false, reason: '被以下已启用插件依赖：' + depLabels.join('、') + '；请先停用它们，再停用本插件' };
      }
      if (typeof rt.unbind === 'function') {
        try { rt.unbind(); } catch (e) { /* 清理异常不阻断停用 */ }
        rt.unbind = null;
        rt.bindDone = false; // 已真正移除监听，重新启用时需要再次 bind
      }
      if (def.lifecycle && typeof def.lifecycle.deactivate === 'function') {
        try { def.lifecycle.deactivate(rt.ctx); } catch (e) { /* 忽略 */ }
      }
      rt.state = 'disabled';
      disabled[id] = true;
      markSurfaceDisabled(def);
      persist();
      emit('plugin.disabled', { id: id });
      return { ok: true };
    }

    function enableAll() {
      var results = [];
      order().forEach(function (id) {
        if (!disabled[id]) return;
        results.push({ id: id, result: setEnabled(id, true) });
      });
      return results;
    }

    function isEnabled(id) {
      return !!(runtime[id] && runtime[id].state === 'active');
    }

    function getSnapshot(id) {
      var entry = registry.getPlugin(id);
      if (!entry || !runtime[id]) return null;
      var meta = entry.def;
      var rt = runtime[id];
      return {
        id: id,
        name: meta.name,
        category: meta.category,
        version: meta.version,
        description: meta.description || '',
        permissions: (meta.permissions || []).slice(),
        requires: meta.requires || {},
        surfaces: (meta.surfaces || []).slice(),
        services: (meta.services || []).slice(),
        state: rt.state,
        enabled: rt.state === 'active',
        hasRender: typeof defs[id].render === 'function',
        lastRenderMs: rt.lastRenderMs,
        renderCount: rt.renderCount,
        errorCount: rt.errorCount,
        lastError: rt.lastError
      };
    }

    function snapshot() { return order().map(getSnapshot).filter(Boolean); }

    function summary() {
      var list = snapshot();
      var active = list.filter(function (p) { return p.enabled; }).length;
      var errors = list.filter(function (p) { return p.state === 'error'; }).length;
      var renderMs = list.reduce(function (a, p) { return a + (p.lastRenderMs || 0); }, 0);
      return {
        total: list.length,
        active: active,
        disabled: list.length - active,
        errors: errors,
        renderMs: renderMs,
        order: order()
      };
    }

    function reload() {
      // 重新执行所有已启用插件的 bind + render（例如布局/主题变化后的重绑）
      var list = order();
      list.forEach(function (id) {
        var rt = runtime[id];
        if (!rt || rt.state !== 'active') return;
        if (!rt.ctx) rt.ctx = buildContext(id);
        if (typeof rt.unbind === 'function') {
          try { rt.unbind(); } catch (e) { /* 忽略 */ }
          rt.unbind = null;
        }
        if (typeof defs[id].bind === 'function') {
          try {
            var ub = defs[id].bind(rt.ctx);
            if (typeof ub === 'function') rt.unbind = ub;
            rt.bindDone = true;
          } catch (e) {
            rt.errorCount += 1;
            rt.lastError = String((e && e.message) || e);
          }
        }
      });
      return renderAll();
    }

    return {
      define: define,
      provide: provide,
      start: start,
      isStarted: isStarted,
      renderAll: renderAll,
      renderPlugin: renderPlugin,
      setEnabled: setEnabled,
      enableAll: enableAll,
      isEnabled: isEnabled,
      snapshot: snapshot,
      getSnapshot: getSnapshot,
      summary: summary,
      reload: reload,
      order: order,
      on: on,
      emit: emit
    };
  }

  return { create: createHost, GRANTABLE: GRANTABLE.slice() };
});