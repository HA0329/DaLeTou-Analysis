/*
 * 阶段 5：轻量插件注册中心单元测试
 *
 * 覆盖：注册校验、依赖排序、缺失 / 循环 / 版本不兼容、权限边界、
 * 生命周期错误隔离、事件总线与内置插件清单。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Registry = require('../js/feature-registry.js');
const BuiltIn = require('../js/builtin-plugins.js');

function baseDef(overrides) {
  return Object.assign({
    id: 'demo-plugin',
    name: '演示插件',
    category: 'tool',
    version: '1.0.0',
    description: '测试用',
    permissions: ['data.read', 'ui.render']
  }, overrides);
}

test('合法插件可以注册并按依赖顺序激活', () => {
  const reg = Registry.create();
  const order = [];
  reg.register(baseDef({
    id: 'b',
    name: '基础插件',
    lifecycle: { activate: () => order.push('b') }
  }));
  reg.register(baseDef({
    id: 'a',
    name: '依赖插件',
    requires: { b: '^1.0.0' },
    lifecycle: { activate: () => order.push('a') }
  }));
  const activated = reg.activateAll();
  assert.deepEqual(activated, ['b', 'a']);
  assert.deepEqual(order, ['b', 'a']);
  assert.equal(reg.getPlugin('a').state, 'active');
});

test('重复 id、未知分类、非法权限都会被拒绝', () => {
  const reg = Registry.create();
  reg.register(baseDef({ id: 'x' }));
  assert.throws(() => reg.register(baseDef({ id: 'x' })), /id 已存在/);
  assert.throws(() => reg.register(baseDef({ id: 'y', category: 'hacker' })), /category/);
  assert.throws(() => reg.register(baseDef({ id: 'z', permissions: ['remote.exec'] })), /未声明权限/);
});

test('缺少必需依赖、循环依赖、版本不兼容都会阻断启动', () => {
  const missing = Registry.create();
  missing.register(baseDef({ id: 'a', requires: { ghost: '*' } }));
  assert.throws(() => missing.activateAll(), /缺少必需插件/);

  const cycle = Registry.create();
  cycle.register(baseDef({ id: 'a', requires: { b: '*' } }));
  cycle.register(baseDef({ id: 'b', requires: { a: '*' } }));
  assert.throws(() => cycle.activateAll(), /循环/);

  const mismatch = Registry.create();
  mismatch.register(baseDef({ id: 'dep', version: '2.0.0' }));
  mismatch.register(baseDef({ id: 'main', requires: { dep: '^1.0.0' } }));
  assert.throws(() => mismatch.activateAll(), /版本不兼容/);
});

test('版本兼容规则支持精确、^ 与 ~', () => {
  assert.equal(Registry.satisfies('1.2.3', '1.2.3'), true);
  assert.equal(Registry.satisfies('1.3.0', '^1.0.0'), true);
  assert.equal(Registry.satisfies('2.0.0', '^1.0.0'), false);
  assert.equal(Registry.satisfies('1.2.9', '~1.2.0'), true);
  assert.equal(Registry.satisfies('1.3.0', '~1.2.0'), false);
});

test('权限必须在插件声明与注册表授予范围内', () => {
  const reg = Registry.create({ permissions: ['data.read', 'ui.render'] });
  reg.register(baseDef({ id: 'tool', permissions: ['data.read'] }));
  assert.equal(reg.can('tool', 'data.read'), true);
  assert.equal(reg.can('tool', 'ui.render'), false);
  assert.equal(reg.can('missing', 'data.read'), false);
});

test('单个插件生命周期异常被隔离，不阻断其他插件', () => {
  const reg = Registry.create();
  reg.register(baseDef({
    id: 'broken',
    lifecycle: { activate: () => { throw new Error('boom'); } }
  }));
  reg.register(baseDef({ id: 'good', name: '正常插件' }));
  reg.activateAll();
  assert.equal(reg.getPlugin('broken').state, 'error');
  assert.match(reg.getPlugin('broken').error, /boom/);
  assert.equal(reg.getPlugin('good').state, 'active');
});

test('注册与激活事件通过受控事件总线分发', () => {
  const reg = Registry.create();
  const events = [];
  reg.on('plugin.registered', (e) => events.push(['registered', e.id]));
  reg.on('plugin.active', (e) => events.push(['active', e.id]));
  reg.register(baseDef({ id: 'evt' }));
  reg.activateAll();
  assert.deepEqual(events, [['registered', 'evt'], ['active', 'evt']]);
});

test('内置插件完成登记，实验插件依赖频率分析插件', () => {
  const reg = Registry.create();
  const snapshot = BuiltIn.register(reg, { game: 'DLT' });
  const ids = snapshot.map((p) => p.id);
  assert.ok(ids.includes('frequency-analysis'));
  assert.ok(ids.includes('experiment-lab'));
  const experiment = reg.getPlugin('experiment-lab');
  assert.equal(experiment.state, 'active');
  assert.deepEqual(Object.keys(experiment.def.requires), ['frequency-analysis']);
  assert.ok(experiment.def.permissions.includes('experiment.run'));
});
