/*
 * FeatureRegistry —— 静态应用内的轻量插件注册中心（浏览器 / Node 共用，零依赖）
 *
 * 阶段 5 目标：先提供受控内置插件接口，不执行任意第三方在线脚本。
 * 能力范围：
 *   - 插件元信息、分类、版本与路由登记
 *   - 依赖顺序解析、缺失依赖与版本兼容检查
 *   - 声明式权限与访问检查
 *   - install / activate / deactivate / uninstall 生命周期
 *   - 单插件错误隔离，事件总线用于受控通信
 *
 * 插件只能通过 registry 暴露的 API 通信，不直接改写主应用全局状态。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FeatureRegistry = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CATEGORIES = ['analysis', 'data-source', 'experiment', 'visualization', 'tool'];
  var PERMISSIONS = ['data.read', 'experiment.run', 'ui.render', 'config.read', 'config.write', 'share.export'];
  var LIFECYCLE_HOOKS = ['install', 'activate', 'deactivate', 'uninstall'];

  function isNonEmptyString(v) { return typeof v === 'string' && v.trim().length > 0; }

  function parseVersion(v) {
    if (!isNonEmptyString(v)) return null;
    var parts = String(v).trim().split('.');
    if (parts.length !== 3) return null;
    var nums = parts.map(function (p) { return /^\d+$/.test(p) ? Number(p) : NaN; });
    return nums.every(function (n) { return isFinite(n); }) ? nums : null;
  }

  function compareVersion(a, b) {
    for (var i = 0; i < 3; i++) {
      if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
    }
    return 0;
  }

  function satisfies(version, range) {
    var actual = parseVersion(version);
    if (!actual) return false;
    if (!range || range === '*') return true;
    var m = String(range).trim().match(/^([~^]?)(\d+)\.(\d+)\.(\d+)$/);
    if (!m) return false;
    var req = [Number(m[2]), Number(m[3]), Number(m[4])];
    if (m[1] === '^') return actual[0] === req[0] && compareVersion(actual, req) >= 0;
    if (m[1] === '~') return actual[0] === req[0] && actual[1] === req[1] && compareVersion(actual, req) >= 0;
    return actual.join('.') === String(range).trim();
  }

  function normalizeRequires(value) {
    var out = {};
    if (!value) return out;
    if (Array.isArray(value)) {
      value.forEach(function (id) { out[id] = '*'; });
      return out;
    }
    Object.keys(value).forEach(function (id) { out[id] = String(value[id] || '*'); });
    return out;
  }

  function validateDescriptor(def) {
    var errors = [];
    if (!def || typeof def !== 'object') return ['插件描述必须是对象'];
    if (!/^[a-z][a-z0-9-]*$/.test(def.id || '')) errors.push('id 必须是小写 kebab-case 字符串');
    if (!isNonEmptyString(def.name)) errors.push('name 不能为空');
    if (CATEGORIES.indexOf(def.category) < 0) errors.push('category 必须是：' + CATEGORIES.join(' / '));
    if (!parseVersion(def.version)) errors.push('version 必须是 semver 形如 1.0.0');
    (def.permissions || []).forEach(function (p) {
      if (PERMISSIONS.indexOf(p) < 0) errors.push('未声明权限：' + p);
    });
    if (def.lifecycle && typeof def.lifecycle !== 'object') errors.push('lifecycle 必须是对象');
    if (def.lifecycle) {
      Object.keys(def.lifecycle).forEach(function (hook) {
        if (LIFECYCLE_HOOKS.indexOf(hook) < 0) errors.push('未知生命周期：' + hook);
        if (typeof def.lifecycle[hook] !== 'function') errors.push('lifecycle.' + hook + ' 必须是函数');
      });
    }
    if (def.configDefaults && typeof def.configDefaults !== 'object') errors.push('configDefaults 必须是对象');
    ['surfaces', 'services', 'provides'].forEach(function (key) {
      if (def[key] != null && !Array.isArray(def[key])) errors.push(key + ' 必须是数组');
    });
    if (def.surfaces) def.surfaces.forEach(function (s) { if (!isNonEmptyString(s)) errors.push('surfaces 项必须是非空字符串'); });
    if (def.services) def.services.forEach(function (s) { if (!isNonEmptyString(s)) errors.push('services 项必须是非空字符串'); });
    return errors;
  }

  function createRegistry(opts) {
    opts = opts || {};
    var plugins = {};
    var listeners = {};
    var grantedPermissions = opts.permissions || PERMISSIONS.slice();
    var sharedContext = Object.assign({}, opts.context);

    function emit(type, payload) {
      (listeners[type] || []).forEach(function (fn) {
        try { fn(payload); } catch (e) { /* 监听器异常不阻断注册表 */ }
      });
    }

    function publicApi() {
      return {
        can: function (pluginId, permission) { return can(pluginId, permission); },
        emit: emit,
        on: on,
        setConfig: setConfig,
        snapshot: snapshot
      };
    }

    function register(def) {
      var errors = validateDescriptor(def);
      if (errors.length) throw new Error('插件注册失败：' + errors.join('；'));
      if (plugins[def.id]) throw new Error('插件 id 已存在：' + def.id);

      var entry = {
        def: def,
        state: 'registered',
        error: null,
        config: Object.assign({}, def.configDefaults || {}),
        registeredAt: Date.now()
      };
      entry.context = {
        id: def.id,
        config: entry.config,
        api: publicApi(),
        emit: function (type, payload) { emit(type, Object.assign({ pluginId: def.id }, payload)); }
      };
      plugins[def.id] = entry;
      emit('plugin.registered', { id: def.id, category: def.category, version: def.version });
      return entry;
    }

    function resolveOrder() {
      var done = {};
      var visiting = {};
      var order = [];

      function visit(id) {
        if (done[id]) return;
        if (visiting[id]) throw new Error('插件依赖存在循环：' + id);
        visiting[id] = true;
        var requires = normalizeRequires(plugins[id].def.requires);
        Object.keys(requires).forEach(function (dep) {
          if (!plugins[dep]) throw new Error('缺少必需插件：' + dep + '（被 ' + id + ' 依赖）');
          if (!satisfies(plugins[dep].def.version, requires[dep])) {
            throw new Error('版本不兼容：' + id + ' 需要 ' + dep + ' ' + requires[dep] + '，当前 ' + plugins[dep].def.version);
          }
          visit(dep);
        });
        visiting[id] = false;
        done[id] = true;
        order.push(id);
      }

      Object.keys(plugins).forEach(visit);
      return order;
    }

    function runHook(entry, hook, payload) {
      var fn = entry.def.lifecycle && entry.def.lifecycle[hook];
      if (typeof fn !== 'function') return { skipped: true };
      try {
        var result = fn(payload, entry.context);
        return { ok: true, result: result };
      } catch (e) {
        entry.state = 'error';
        entry.error = String((e && e.message) || e);
        emit('plugin.error', { id: entry.def.id, hook: hook, error: entry.error });
        return { ok: false, error: entry.error };
      }
    }

    function activateAll() {
      var order = resolveOrder();
      order.forEach(function (id) {
        var entry = plugins[id];
        if (entry.state === 'registered' || entry.state === 'error') {
          var installed = runHook(entry, 'install', sharedContext);
          if (entry.state !== 'error' && (installed.ok || installed.skipped)) entry.state = 'installed';
        }
        if (entry.state !== 'error') {
          var activated = runHook(entry, 'activate', sharedContext);
          if (activated.ok || activated.skipped) {
            entry.state = 'active';
            emit('plugin.active', { id: id });
          }
        }
      });
      return order;
    }

    function deactivateAll() {
      resolveOrder().reverse().forEach(function (id) {
        var entry = plugins[id];
        if (entry.state === 'active' || entry.state === 'error') {
          runHook(entry, 'deactivate', sharedContext);
          if (entry.state !== 'error') entry.state = 'deactivated';
        }
      });
    }

    function uninstallAll() {
      resolveOrder().reverse().forEach(function (id) {
        var entry = plugins[id];
        runHook(entry, 'uninstall', sharedContext);
        if (entry.state !== 'error') entry.state = 'uninstalled';
      });
    }

    function can(pluginId, permission) {
      var entry = plugins[pluginId];
      if (!entry) return false;
      return grantedPermissions.indexOf(permission) >= 0 && (entry.def.permissions || []).indexOf(permission) >= 0;
    }

    function setConfig(pluginId, patch) {
      var entry = plugins[pluginId];
      if (!entry) throw new Error('插件不存在：' + pluginId);
      if (!can(pluginId, 'config.write')) throw new Error('插件未申请 config.write 权限：' + pluginId);
      entry.config = Object.assign({}, entry.config, patch);
      emit('plugin.config', { id: pluginId, config: entry.config });
    }

    function on(type, fn) {
      if (typeof fn !== 'function') throw new Error('监听器必须是函数');
      (listeners[type] = listeners[type] || []).push(fn);
      return function () { off(type, fn); };
    }

    function off(type, fn) {
      if (!listeners[type]) return;
      listeners[type] = listeners[type].filter(function (x) { return x !== fn; });
    }

    function getPlugin(id) { return plugins[id] || null; }

    function snapshot() {
      return Object.keys(plugins).map(function (id) {
        var entry = plugins[id];
        var def = entry.def;
        return {
          id: def.id,
          name: def.name,
          category: def.category,
          version: def.version,
          description: def.description || '',
          permissions: (def.permissions || []).slice(),
          requires: normalizeRequires(def.requires),
          optional: normalizeRequires(def.optional),
          routes: (def.routes || []).slice(),
          state: entry.state,
          error: entry.error,
          config: Object.assign({}, entry.config)
        };
      });
    }

    return {
      register: register,
      activateAll: activateAll,
      deactivateAll: deactivateAll,
      uninstallAll: uninstallAll,
      resolveOrder: resolveOrder,
      can: can,
      getPlugin: getPlugin,
      setConfig: setConfig,
      on: on,
      off: off,
      emit: emit,
      snapshot: snapshot,
      categories: CATEGORIES.slice(),
      permissions: PERMISSIONS.slice()
    };
  }

  return { create: createRegistry, satisfies: satisfies, CATEGORIES: CATEGORIES.slice(), PERMISSIONS: PERMISSIONS.slice() };
});
