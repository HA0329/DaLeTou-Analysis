/*
 * 双色球页面契约测试：HTML 与 JS 的 id / 锚点 / 资源引用必须一致。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const HTML_FILE = '双色球历史数据分析.html';
const html = fs.readFileSync(path.join(ROOT, HTML_FILE), 'utf8');
const JS_FILES = ['js/game-app.js', 'js/ssq-app.js', 'js/game-check.js', 'js/ssq-check.js', 'js/dlt-charts.js', 'js/game-core.js', 'js/ssq-core.js', 'js/ssq-sources.js', 'js/game-shared.js', 'js/game-rules.js', 'js/ssq-shared.js', 'js/pick-lab-core.js', 'js/pick-lab.js', 'js/feature-registry.js', 'js/plugin-host.js', 'js/builtin-plugins.js', 'js/plugins/overview-workbench.js', 'js/plugins/frequency-analysis.js', 'js/plugins/visualization-core.js', 'js/plugins/prize-tools.js', 'js/plugins/experiment-lab.js', 'js/plugins/history-records.js', 'js/plugins/pick-lab-tool.js', 'js/plugins/number-check.js', 'js/plugins/randomness-lab.js'];
const jsSources = JS_FILES.map((f) => ({ file: f, code: fs.readFileSync(path.join(ROOT, f), 'utf8') }));

function matchAll(code, re) {
  const out = [];
  let m;
  while ((m = re.exec(code)) !== null) out.push(m[1]);
  return out;
}

test('SSQ HTML 中所有 id 唯一', () => {
  const ids = matchAll(html, /\sid="([^"]+)"/g);
  const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
  assert.deepEqual([...new Set(dup)], [], '存在重复 id：' + [...new Set(dup)].join(', '));
});

test('SSQ JS 引用的元素 id 都存在于 HTML', () => {
  const htmlIds = new Set(matchAll(html, /\sid="([^"]+)"/g));
  jsSources.forEach(({ code }) => matchAll(code, /id="([A-Za-z0-9_-]+)"/g).forEach((id) => htmlIds.add(id)));
  const missing = [];
  jsSources.forEach(({ file, code }) => {
    matchAll(code, /\$\('([A-Za-z0-9_-]+)'\)/g)
      .concat(matchAll(code, /getElementById\('([A-Za-z0-9_-]+)'\)/g))
      .forEach((id) => { if (!htmlIds.has(id)) missing.push(file + ' → #' + id); });
  });
  assert.deepEqual([...new Set(missing)], [], 'JS 引用了 HTML 中不存在的 id');
});

test('SSQ 导航链接与分区一一对应', () => {
  const navBlock = html.slice(html.indexOf('<nav'), html.indexOf('</nav>'));
  const navSecs = matchAll(navBlock, /data-sec="([^"]+)"/g);
  const sectionIds = matchAll(html, /<section[^>]*id="([^"]+)"/g);
  assert.equal(new Set(navSecs).size, navSecs.length, '导航不应有重复项');
  assert.deepEqual(navSecs.slice().sort(), sectionIds.slice().sort(), '导航项与 section 必须完全对应');
  matchAll(navBlock, /<a href="#([^"]+)" data-sec=/g).forEach((id) => {
    assert.ok(sectionIds.includes(id), '导航指向不存在的分区 #' + id);
  });
});

test('SSQ 研究工作台已移除，主内容直接从概览开始', () => {
  assert.doesNotMatch(html, /id="workbench"/, '研究工作台区块应已删除');
  assert.doesNotMatch(html, /id="wbSummary"/, '工作台摘要容器应已删除');
  assert.doesNotMatch(html, /Research Workbench|wb-groups|wb-links/, '不应残留工作台分区或分组');
  assert.match(html, /<main>\s*<!-- ============ 概览 ============ -->\s*<section class="cards" id="overview"/, '主内容应从概览开始');
});

test('SSQ HTML 引用的本地资源都存在', () => {
  const refs = []
    .concat(matchAll(html, /<script[^>]+src="([^"]+)"/g))
    .concat(matchAll(html, /<link[^>]+href="([^"]+)"/g))
    .concat(matchAll(html, /<img[^>]+src="([^"]+)"/g));
  refs.filter((r) => !/^(https?:|data:)/.test(r)).forEach((r) => {
    const clean = r.split('?')[0].split('#')[0];
    assert.ok(fs.existsSync(path.join(ROOT, clean)), '缺少资源文件：' + r);
  });
});

test('SSQ 脚本加载顺序满足依赖', () => {
  const order = matchAll(html, /<script defer src="([^"]+)"/g).map((r) => r.split('?')[0]);
  assert.deepEqual(order, ['ssq-data.js', 'js/game-rules.js', 'js/game-shared.js', 'js/ssq-shared.js', 'js/ssq-sources.js', 'js/game-core.js', 'js/ssq-core.js', 'js/dlt-charts.js', 'js/feature-registry.js', 'js/plugin-host.js', 'js/builtin-plugins.js', 'js/plugins/overview-workbench.js', 'js/plugins/frequency-analysis.js', 'js/plugins/visualization-core.js', 'js/plugins/prize-tools.js', 'js/plugins/experiment-lab.js', 'js/plugins/history-records.js', 'js/plugins/pick-lab-tool.js', 'js/plugins/number-check.js', 'js/plugins/randomness-lab.js', 'js/pick-lab-core.js', 'js/pick-lab.js', 'js/game-check.js', 'js/ssq-check.js', 'js/game-share.js', 'js/ssq-share.js', 'js/game-app.js', 'js/ssq-app.js']);
});

test('SSQ 所有 canvas 都带 chart-tip 提示容器', () => {
  const canvases = matchAll(html, /<canvas[^>]*id="([^"]+)"[^>]*>/g);
  assert.ok(canvases.length >= 15, '应至少注册 15 个图表画布（实际 ' + canvases.length + '）');
  const blocks = html.split(/<canvas/).slice(1);
  blocks.forEach((b, i) => {
    if (/^\s*id="shareCanvas"/.test(b)) return;
    const head = b.slice(0, b.indexOf('</div>') + 6);
    assert.ok(head.includes('chart-tip'), '第 ' + (i + 1) + ' 个 canvas 缺少 .chart-tip 容器');
  });
});

test('ssq-data.js 存在且能被解析校验', () => {
  const Shared = require('../js/ssq-shared.js');
  const file = path.join(ROOT, 'ssq-data.js');
  assert.ok(fs.existsSync(file), 'ssq-data.js 不存在');
  const rows = Shared.parseDataFileText(fs.readFileSync(file, 'utf8'));
  assert.ok(rows.length > 1000);
  assert.equal(Shared.assertRows(rows), true);
  assert.match(rows[0][0], /^\d{7}$/);
  assert.equal(rows[0][2].length, 6);
  assert.equal(rows[0][3].length, 1);
});

test('SSQ 使用独立 PWA manifest', () => {
  assert.match(html, /<link rel="manifest" href="manifest-ssq\.webmanifest">/);
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest-ssq.webmanifest'), 'utf8'));
  assert.match(manifest.start_url, /双色球历史数据分析\.html$/);
  assert.equal(manifest.theme_color, '#9d0a22');
});

test('SSQ 数据诊所链接与自动同步时间正确', () => {
  const app = fs.readFileSync(path.join(ROOT, 'js/game-app.js'), 'utf8') + '\n' + fs.readFileSync(path.join(ROOT, 'js/ssq-app.js'), 'utf8');
  const modal = html.slice(html.indexOf('id="dataModal"'), html.indexOf('id="shareModal"'));
  assert.match(modal, /actions\/workflows\/update-ssq-data\.yml/);
  assert.doesNotMatch(modal, /update-data\.yml/);
  assert.match(modal, /21:45/);
  assert.doesNotMatch(modal, /22:00/);
  assert.match(app, /21:45/);
  assert.doesNotMatch(app, /22:00/);
});

test('SSQ Service Worker 缓存清单包含双色球 manifest', () => {
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  assert.match(sw, /manifest-ssq\.webmanifest/);
  assert.match(sw, /双色球历史数据分析\.html/);
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.ok(sw.includes('dlt-cache-v' + pkg.version), '缓存名应与 package.json 版本一致');
});

test('SSQ 插件中心：位于记录与支持之间，且在导航栏有独立入口', () => {
  const navBlock = html.slice(html.indexOf('<nav'), html.indexOf('</nav>'));
  const navSecs = matchAll(navBlock, /data-sec="([^"]+)"/g);
  const i = navSecs.indexOf('plugins');
  assert.ok(i > 0, '主导航缺少插件中心入口');
  assert.equal(navSecs[i - 1], 'records', '导航：插件中心应排在记录之后');
  assert.equal(navSecs[i + 1], 'donate', '导航：插件中心应排在支持之前');
  assert.match(navBlock, /<a href="#plugins" data-sec="plugins">插件中心<\/a>/, '导航栏应显示插件中心入口');

  const sectionIds = matchAll(html, /<section[^>]*id="([^"]+)"/g);
  const si = sectionIds.indexOf('plugins');
  assert.ok(si > 0, '页面缺少插件中心分区 section#plugins');
  assert.equal(sectionIds[si - 1], 'records', '页面分区：插件中心应在记录之后');
  assert.equal(sectionIds[si + 1], 'donate', '页面分区：插件中心应在支持之前');

  const wb = html.slice(html.indexOf('id="workbench"'), html.indexOf('id="overview"'));
  assert.ok(!wb.includes('id="pluginRegistry"'), '插件中心不应再嵌在工作台里');
  assert.equal(html.split('id="pluginRegistry"').length - 1, 1, '插件中心容器全页只能有一个');
  const pluginsSec = html.slice(html.indexOf('id="plugins"'), html.indexOf('id="donate"'));
  assert.match(pluginsSec, /id="pluginRegistry"/, '插件中心容器应位于 section#plugins 内');
  assert.match(pluginsSec, /panel-toggle/, '插件中心面板应支持与其他面板一致的折叠交互');
});
