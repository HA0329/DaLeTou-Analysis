/*
 * 双色球页面集成冒烟测试：在最小 DOM 桩里真实执行 ssq-app.js（通用 game-app.js + 双色球配置）
 * 覆盖：首次渲染各面板、统计数据与文案为双色球口径、无「后区专项」面板也能正常初始化、
 * 模拟选号对照最新一期判定、导出 CSV 文件名与表头。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createSandbox } = require('./helpers/mock-dom.js');
const SsqShared = require('../js/ssq-shared.js');

const ROOT = path.join(__dirname, '..');
const rawData = SsqShared.parseDataFileText(fs.readFileSync(path.join(ROOT, 'ssq-data.js'), 'utf8'));

const SCRIPTS = [
  'js/game-rules.js', 'js/game-shared.js', 'js/ssq-shared.js', 'js/ssq-sources.js',
  'js/game-core.js', 'js/ssq-core.js', 'js/dlt-charts.js',
  'js/feature-registry.js', 'js/plugin-host.js', 'js/builtin-plugins.js',
  'js/plugins/overview-workbench.js', 'js/plugins/frequency-analysis.js',
  'js/plugins/visualization-core.js', 'js/plugins/prize-tools.js',
  'js/plugins/experiment-lab.js', 'js/plugins/history-records.js',
  'js/plugins/pick-lab-tool.js', 'js/plugins/number-check.js',
  'js/pick-lab-core.js', 'js/pick-lab.js',
  'js/game-check.js', 'js/ssq-check.js', 'js/game-share.js', 'js/ssq-share.js',
  'js/game-app.js', 'js/ssq-app.js'
];

function bootPage(opts) {
  const env = createSandbox(Object.assign({ ssqRawData: rawData }, opts));
  vm.createContext(env.sandbox);
  SCRIPTS.forEach((f) => {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), env.sandbox, { filename: f });
  });
  return env;
}
function text(el) { return (el && el.innerHTML) || ''; }

test('双色球页面初始化：不抛异常且各面板都有内容', () => {
  const env = bootPage();
  const g = env.getEl;
  assert.match(text(g('overview')), /数据总期数/);
  assert.match(text(g('wbSummary')), new RegExp('第 ' + rawData[0][0] + ' 期'), '工作台未渲染最新开奖');
  assert.match(text(g('wbSummary')), /开奖号码/, '工作台号码卡片未渲染');
  assert.match(text(g('pluginRegistry')), /内置插件/, '双色球插件清单未渲染');
  assert.match(text(g('pluginRegistry')), /策略实验实验室/, '实验插件未登记');
  assert.match(text(g('overview')), /红球平均和值/);
  assert.match(text(g('overview')), /本期开奖后/);
  assert.match(text(g('heroSub')), /覆盖第 \d{7} 期/);
  assert.match(text(g('latestDraw')), /第 \d{7} 期/);
  assert.match(text(g('latestAnnounce')), /双色球：红球 33 选 6/);
  assert.match(text(g('poolCards')), /奖池覆盖期数/);
  assert.doesNotMatch(text(g('poolCards')), /8亿/);
  assert.match(text(g('trendFront')), /期号/);
  assert.match(text(g('trendBack')), /期号/);
  assert.match(text(g('freqTest')), /χ²=/, '均匀性检验未渲染');
  assert.match(text(g('freqTest')), /Bonferroni/, '多重检验校正说明未渲染');
  assert.match(text(g('frontHotList')), /95% CI/, '红球热号榜未渲染置信区间');
  assert.match(text(g('omitFrontTable')), /当前遗漏/);
  assert.match(text(g('frontPairs')), /期出现/);
  assert.match(text(g('spanStats')), /平均跨度/);
  assert.match(text(g('repeatStats')), /平均每期重号/);
  assert.match(text(g('mod3Stats')), /AC 值/);
  assert.match(text(g('prizeStats')), /返奖率/);
  assert.match(text(g('predResult')), /综合加权 1/);
  assert.match(text(g('recordTable')), /红球/);
  assert.match(text(g('pickResult')), /随机 1/);
  assert.match(text(g('dataChip')), /期$/);
  assert.match(text(g('sumZoneList')), /33 选 6/);
  // 大乐透专属「后区专项」不应对双色球渲染
  assert.equal(text(g('backStats')), '');
});

test('双色球模拟选号对照最新一期判定', () => {
  const env = bootPage();
  env.getEl('btnPickCheck').fire('click');
  const out = text(env.getEl('pickCheckResult'));
  assert.match(out, /对照第 \d{7} 期/);
  assert.match(out, /注固定奖合计/);
});

test('双色球导出 CSV 使用双色球表头与文件名', () => {
  const env = bootPage();
  let csv = '';
  env.sandbox.Blob = function (parts) { csv = String(parts[0]); };
  let download = '';
  env.document.createElement = function (tag) {
    const el = new (require('./helpers/mock-dom.js').MockElement)(tag);
    Object.defineProperty(el, 'click', { value: function () { download = el.download; } });
    return el;
  };
  env.getEl('btnExportCSV').fire('click');
  assert.match(csv.split('\n')[0], /红球,蓝球/);
  assert.match(download, /^双色球历史开奖_\d+\.csv$/);
});

test('双色球页面显示在线数据源提示', () => {
  const env = bootPage();
  const title = env.getEl('btnUpdate').title;
  assert.match(title, /福彩官网|新浪彩票/);
});
