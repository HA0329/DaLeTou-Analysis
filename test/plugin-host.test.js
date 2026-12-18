/*
 * 阶段 6：PluginHost 插件宿主内核单元测试
 *
 * 覆盖：服务注入边界、权限网关、生命周期（setup/bind/render）、依赖拓扑调度、
 * 单个插件异常隔离、运行时启停（含依赖拦截）、持久化与事件总线。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Registry = require('../js/feature-registry.js');
const Host = require('../js/plugin-host.js');

function makeHost(opts) {
  opts = opts || {};
  const reg = Registry.create({
    permissions: opts.permissions || ['data.read', 'ui.render', 'experiment.run']
  });
  const host = Host.create({
    registry: reg,
    permissions: opts.permissions || ['data.read', 'ui.render', 'experiment.run'],
    disabled: opts.disabled || [],
    storage: opts.storage || { set() {} },
    api: Object.assign({ state: () => ({ n: 1 }), stats: () => ({ avg: 2 }), allStats: () => ({ avg: 3 }), core: () => ({ core: true }), shared: () => ({ shared: true }), charts: () => ({ charts: true }), toast() {} }, opts.api || {})
  });
  return { reg, host };
}

function def(id, extra) {
  return Object.assign({
    id,
    name: '插件' + id,
    category: 'tool',
    version: '1.0.0',
    description: '测试',
    permissions: ['data.read', 'ui.render']
  }, extra || {});
}

test('宿主按依赖拓扑顺序启动并渲染，记录每插件统计', () => {
  const { host } = makeHost();
  const calls = [];
  host.provide('renderers', { draw: (id) => calls.push('render:' + id) });
  host.define(def('base', {
    services: ['renderers'], surfaces: ['baseBox'],
    setup: () => { calls.push('setup:base'); return () => calls.push('cleanup:base'); },
    bind: () => { calls.push('bind:base'); },
    render: (ctx) => ctx.services.renderers.draw('base')
  }));
  host.define(def('child', {
    requires: { base: '^1.0.0' }, services: ['renderers'],
    render: (ctx) => ctx.services.renderers.draw('child')
  }));
  const started = host.start();
  assert.equal(started.ok, true);
  assert.deepEqual(started.order, ['base', 'child']);
  assert.equal(host.isStarted(), true);
  const res = host.renderAll();
  assert.equal(res.ok, true);
  assert.equal(res.count, 2);
  assert.deepEqual(calls, ['setup:base', 'bind:base', 'render:base', 'render:child']);
  const snap = host.getSnapshot('base');
  assert.equal(snap.state, 'active');
  assert.equal(snap.enabled, true);
  assert.equal(snap.renderCount, 1);
  assert.equal(snap.lastRenderMs >= 0, true);
  assert.equal(host.summary().active, 2);
});

test('未声明服务或未声明权限时，插件调用会被宿主拒绝', () => {
  const { host } = makeHost();
  host.provide('renderers', { ok: true });
  let serviceError = null;
  let permError = null;
  host.define(def('no-service', {
    render: (ctx) => { try { ctx.service('renderers'); } catch (e) { serviceError = e.message; } }
  }));
  host.define(def('no-perm', {
    permissions: ['ui.render'],
    render: (ctx) => { try { ctx.api.getStats(); } catch (e) { permError = e.message; } }
  }));
  host.define(def('has-perm', {
    permissions: ['data.read'],
    render: (ctx) => { assert.deepEqual(ctx.api.getStats(), { avg: 2 }); }
  }));
  host.start();
  host.renderAll();
  assert.match(serviceError, /未声明服务依赖/);
  assert.match(permError, /未获得权限/);
  assert.equal(host.getSnapshot('has-perm').errorCount, 0);
});

test('渲染异常只隔离到单个插件，其他插件照常渲染', () => {
  const { host } = makeHost();
  const rendered = [];
  const marked = [];
  global.document = { getElementById: (id) => ({ classList: { add: (c) => marked.push(id + ':' + c), remove() {} }, setAttribute() {}, removeAttribute() {} }) };
  try {
    host.define(def('bad', { surfaces: ['badBox'], render: () => { throw new Error('boom'); } }));
    host.define(def('good', { render: () => rendered.push('good') }));
    host.start();
    const r = host.renderAll();
    assert.equal(r.ok, false);
    assert.equal(r.failed.length, 1);
    assert.equal(r.failed[0].id, 'bad');
    assert.deepEqual(rendered, ['good']);
    assert.equal(host.getSnapshot('bad').errorCount, 1);
    assert.match(host.getSnapshot('bad').lastError, /boom/);
    assert.ok(marked.indexOf('badBox:plugin-render-error') >= 0);
    assert.equal(host.getSnapshot('good').errorCount, 0);
  } finally {
    delete global.document;
  }
});

test('setup 抛错不阻断后续插件启动', () => {
  const { host } = makeHost();
  host.define(def('broken', { setup: () => { throw new Error('setup fail'); }, render: () => { throw new Error('should not run'); } }));
  host.define(def('fine', { render: () => {} }));
  const res = host.start();
  assert.equal(res.ok, false);
  assert.equal(host.getSnapshot('broken').state, 'error');
  assert.equal(host.getSnapshot('fine').state, 'active');
  const r = host.renderAll();
  assert.equal(r.count, 1);
});

test('运行时停用/启用：依赖被拦住，叶插件可停用并持久化', () => {
  const saved = [];
  const { host } = makeHost({ storage: { set: (ids) => saved.push(ids.slice()) } });
  let renders = 0;
  host.provide('renderers', {});
  host.define(def('core', { surfaces: ['coreBox'], render: () => { renders += 1; } }));
  host.define(def('feature', { requires: { core: '^1.0.0' }, surfaces: ['featureBox'], render: () => { renders += 1; } }));
  host.define(def('plugin', { surfaces: [], render: () => { renders += 1; } }));
  host.start();
  host.renderAll();

  // 停用被依赖的 core 应被拒绝
  const denied = host.setEnabled('core', false);
  assert.equal(denied.ok, false);
  assert.match(denied.reason, /feature/);
  assert.equal(host.getSnapshot('core').state, 'active');

  // 停用无依赖的 plugin 成功
  const off = host.setEnabled('plugin', false);
  assert.equal(off.ok, true);
  assert.equal(host.getSnapshot('plugin').state, 'disabled');
  assert.equal(host.isEnabled('plugin'), false);
  assert.deepEqual(saved[saved.length - 1], ['plugin']);

  // 停用后的插件不再参与渲染
  const before = renders;
  host.renderAll();
  assert.equal(renders - before, 2);

  // 再启用后恢复渲染并持久化
  const on = host.setEnabled('plugin', true);
  assert.equal(on.ok, true);
  assert.equal(host.getSnapshot('plugin').state, 'active');
  assert.deepEqual(saved[saved.length - 1], []);

  // 先停用依赖者，再停用 core 就允许
  assert.equal(host.setEnabled('feature', false).ok, true);
  assert.equal(host.setEnabled('core', false).ok, true);
  // 依赖者未启用时不能重新启用 core 的下游：这里 core 已停用，再启用 feature 应被拒绝
  assert.equal(host.setEnabled('feature', true).ok, false);
  // 全部启用按拓扑顺序恢复
  const all = host.enableAll();
  assert.equal(all.every((x) => x.result.ok), true);
  assert.equal(host.isEnabled('core'), true);
  assert.equal(host.isEnabled('feature'), true);
});

test('启动时读取停用偏好，插件处于 disabled 且不执行 setup/render', () => {
  const { host } = makeHost({ disabled: ['skipped'] });
  let ran = 0;
  host.define(def('skipped', { setup: () => { ran += 1; }, render: () => { ran += 1; } }));
  host.define(def('normal', { render: () => { ran += 1; } }));
  host.start();
  host.renderAll();
  assert.equal(ran, 1);
  assert.equal(host.getSnapshot('skipped').state, 'disabled');
  assert.equal(host.summary().active, 1);
  assert.equal(host.summary().disabled, 1);
});

test('重复定义与非函数钩子会被拒绝，宿主事件总线可用', () => {
  const { host } = makeHost();
  host.define(def('dup'));
  assert.throws(() => host.define(def('dup')), /id 已存在/);
  assert.throws(() => host.define(def('badRender', { render: 123 })), /render 必须是函数/);
  assert.throws(() => host.define(def('badSurfaces', { surfaces: 'x' })), /surfaces 必须是数组/);
  const events = [];
  host.on('plugin.enabled', (e) => events.push(['enabled', e.id]));
  host.on('plugin.disabled', (e) => events.push(['disabled', e.id]));
  host.define(def('evt', { render: () => {} }));
  host.start();
  host.setEnabled('evt', false);
  host.setEnabled('evt', true);
  assert.deepEqual(events, [['disabled', 'evt'], ['enabled', 'evt']]);
  assert.equal(host.renderPlugin('ghost').ok, false);
});
test('停用后重新启用不会重复执行 bind，避免事件重复绑定', () => {
  const { host } = makeHost();
  let binds = 0;
  host.define(def('p', { bind: () => { binds += 1; }, render: () => {} }));
  host.start();
  assert.equal(binds, 1);
  host.setEnabled('p', false);
  host.setEnabled('p', true);
  host.setEnabled('p', false);
  host.setEnabled('p', true);
  assert.equal(binds, 1);
  assert.equal(host.isEnabled('p'), true);
});

test('依赖未启用时 setEnabled 返回 missing 列表，依赖恢复后可成功启用', () => {
  const { host } = makeHost();
  host.define(def('dep', { render: () => {} }));
  host.define(def('main', { requires: { dep: '^1.0.0' }, render: () => {} }));
  host.start();
  // 被依赖的 dep 不能直接停用；先停 main 再停 dep
  assert.equal(host.setEnabled('dep', false).ok, false);
  assert.equal(host.setEnabled('main', false).ok, true);
  assert.equal(host.setEnabled('dep', false).ok, true);
  const denied = host.setEnabled('main', true);
  assert.equal(denied.ok, false);
  assert.deepEqual(denied.missing, ['dep']);
  assert.match(denied.reason, /dep/);
  assert.equal(host.setEnabled('dep', true).ok, true);
  assert.equal(host.setEnabled('main', true).ok, true);
  assert.equal(host.getSnapshot('main').state, 'active');
});

test('快照区分是否有独立 render：无渲染插件标记 hasRender=false', () => {
  const { host } = makeHost();
  host.define(def('with-render', { render: () => {} }));
  host.define(def('bind-only', { bind: () => {} }));
  host.start();
  assert.equal(host.getSnapshot('with-render').hasRender, true);
  assert.equal(host.getSnapshot('bind-only').hasRender, false);
});
