/*
 * v3.3.0 整改测试（「实际使用者视角评审」全部修复项）：
 *  - HTML 契约：导航分组、首屏常用入口、在线更新按钮降级、记录每页 20 默认、术语词典、高级信息折叠
 *  - 在线更新快速核对：本地已覆盖最近开奖 + latest.json 一致 → 只请求 latest.json，不访问数据源
 *  - latest.json 显示更新一期 → 不走快速通道
 *  - 遗漏表手机窄屏列序（matchMedia max-width:640px）与桌面列序
 *  - 中奖查询结论前置（中奖 / 未中奖两种）
 *  - 奖金卡 7 项口径 + 加权返奖率副标题
 *  - 历史记录默认每页 20 条
 *  - 插件卡技术详情折叠 + 停用提示带「撤销」
 *  - 数据诊所技术细节折叠
 *  - 分享图 / 规则副标题中文化、数据加载失败按钮
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createSandbox } = require('./helpers/mock-dom.js');
const Shared = require('../js/dlt-shared.js');

const ROOT = path.join(__dirname, '..');
const rawData = Shared.parseDataFileText(fs.readFileSync(path.join(ROOT, 'data.js'), 'utf8'));
const DLT_HTML = fs.readFileSync(path.join(ROOT, '大乐透历史数据分析.html'), 'utf8');
const SSQ_HTML = fs.readFileSync(path.join(ROOT, '双色球历史数据分析.html'), 'utf8');

const PAGES_LOCATION = {
  protocol: 'https:',
  origin: 'https://ha0329.github.io',
  href: 'https://ha0329.github.io/DaLeTou-Analysis/',
  hostname: 'ha0329.github.io'
};

const DLT_SCRIPTS = [
  'js/game-rules.js', 'js/game-shared.js', 'js/dlt-shared.js', 'js/dlt-sources.js', 'js/game-core.js', 'js/dlt-core.js',
  'js/dlt-charts.js', 'js/feature-registry.js', 'js/plugin-host.js', 'js/builtin-plugins.js',
  'js/plugins/overview-workbench.js', 'js/plugins/frequency-analysis.js', 'js/plugins/visualization-core.js',
  'js/plugins/prize-tools.js', 'js/plugins/experiment-lab.js', 'js/plugins/history-records.js',
  'js/plugins/pick-lab-tool.js', 'js/plugins/number-check.js', 'js/plugins/randomness-lab.js',
  'js/game-check.js', 'js/dlt-check.js', 'js/game-share.js', 'js/dlt-share.js', 'js/game-app.js', 'js/dlt-app.js'
];

function bootDlt(opts) {
  opts = opts || {};
  const env = createSandbox(Object.assign({ rawData }, opts));
  // mock-dom 的沙箱字面量里 Date / matchMedia 是写死的，这里按需覆盖为测试用的桩
  if (opts.FakeDate) env.sandbox.Date = opts.FakeDate;
  if (opts.matchMedia) env.sandbox.matchMedia = opts.matchMedia;
  vm.createContext(env.sandbox);
  DLT_SCRIPTS.forEach((f) => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), env.sandbox, { filename: f }));
  return env;
}
function text(el) { return (el && el.innerHTML) || ''; }
async function settle(n) {
  for (let i = 0; i < (n || 60); i++) await new Promise((r) => setTimeout(r, 5));
}
// mock 的 toast() 把文字写进新建的 span / button 子元素（不写 innerHTML），
// 这里拦一下 document.createElement 把每次提示的文字与操作按钮记下来。
function watchToast(env) {
  const entries = [];
  const orig = env.sandbox.document.createElement;
  env.sandbox.document.createElement = function (tag) {
    const el = orig(tag);
    entries.push({ tag: String(tag).toLowerCase(), el });
    return el;
  };
  return {
    text() { return entries.filter((e) => e.tag === 'span').map((e) => e.el.textContent).join(' | '); },
    actions() { return entries.filter((e) => e.tag === 'button').map((e) => e.el); }
  };
}
// 固定「现在」的 Date 子类：让开奖日程判断在任意运行日期都可复现
function makeFakeDate(iso) {
  const fixed = new Date(iso).getTime();
  class FakeDate extends Date {
    constructor(...args) { if (args.length === 0) super(fixed); else super(...args); }
    static now() { return fixed; }
  }
  return FakeDate;
}
const NARROW_MM = () => ({ matches: true, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
const WIDE_MM = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });

// ---------- HTML 契约 ----------

test('HTML：导航分组 4 组 + 首屏常用入口 6 个 + 在线更新为次级按钮', () => {
  [DLT_HTML, SSQ_HTML].forEach((html, idx) => {
    const tag = idx ? '双色球' : '大乐透';
    const groups = html.match(/class="nav-group"/g) || [];
    assert.equal(groups.length, 4, tag + '：导航应有 4 个分组');
    ['总览', '分析', '实验', '其他'].forEach((label) => {
      assert.ok(html.includes('<span class="nav-group-label">' + label + '</span>'), tag + '：缺少分组标签 ' + label);
    });
    const quick = html.match(/class="hero-quick-link"/g) || [];
    assert.equal(quick.length, 6, tag + '：首屏应有 6 个常用入口');
    ['#randomlab', '#check', '#trend', '#omit', '#pick', '#records'].forEach((href) => {
      assert.ok(html.includes('class="hero-quick-link" href="' + href + '"'), tag + '：常用入口缺少 ' + href);
      assert.ok(html.includes('id="' + href.slice(1) + '"'), tag + '：常用入口指向的分区不存在 ' + href);
    });
    const btn = html.match(/<button[^>]*id="btnUpdate"[^>]*>/)[0];
    assert.match(btn, /btn-ghost/, tag + '：在线更新应为次级按钮');
    assert.doesNotMatch(btn, /btn-primary/, tag + '：在线更新不应再是红底主按钮');
  });
});

test('HTML：记录默认每页 20、术语词典、折叠的高级信息（数据诊所 / 页脚）', () => {
  [DLT_HTML, SSQ_HTML].forEach((html, idx) => {
    const tag = idx ? '双色球' : '大乐透';
    assert.match(html, /<option value="20"[^>]*selected/, tag + '：每页 20 条应为默认选中');
    assert.ok(html.includes('<details class="glossary">'), tag + '：缺少术语小词典');
    ['AC 值', '012 路', '回补压力', 'χ²', 'Bonferroni', '95% CI', '加权返奖率', '单期返奖率均值'].forEach((k) => {
      assert.ok(html.includes(k), tag + '：术语词典缺少 ' + k);
    });
    // 数据诊所：dmActionsLink 与说明折叠进 dm-more
    const dmStart = html.indexOf('<details class="dm-more">');
    assert.ok(dmStart > 0, tag + '：数据诊所缺少高级信息折叠');
    const dmBlock = html.slice(dmStart, html.indexOf('</details>', dmStart));
    assert.ok(dmBlock.includes('id="dmActionsLink"'), tag + '：自动更新记录链接应折叠');
    assert.match(dmBlock, /23:30/, tag + '：同步说明应包含 23:30 补跑');
    // 页脚：仓库链接与数据指纹折叠进 footer-about
    const ftStart = html.indexOf('<details class="footer-about">');
    assert.ok(ftStart > 0, tag + '：页脚缺少折叠区');
    const ftBlock = html.slice(ftStart, html.indexOf('</details>', ftStart));
    assert.ok(ftBlock.includes('id="dataFingerprint"'), tag + '：数据指纹应折叠');
    assert.ok(ftBlock.includes('id="repoLink"') || ftBlock.includes('repo-link'), tag + '：仓库链接应折叠');
    assert.ok(!html.includes('DATA HEALTH') && !html.includes('SHARE CARD'), tag + '：面板 kicker 不应残留英文');
  });
});

// ---------- 在线更新快速核对 ----------

test('在线更新：数据已覆盖最近开奖且 latest.json 一致 → 只请求 latest.json 并提示已是最新', async () => {
  // 2026-12-27（周日）12:00 → 大乐透最近已到点开奖 = 2026-12-26 21:45，data.js 最新一期正是 2026-12-26
  const FakeDate = makeFakeDate('2026-12-27T12:00:00+08:00');
  const called = [];
  const fetchImpl = (url) => {
    called.push(String(url));
    if (String(url).indexOf('latest.json') >= 0) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ dlt: { latest: rawData[0][0], latestDate: rawData[0][1] } }) });
    }
    return Promise.reject(new TypeError('不应访问数据源'));
  };
  // timerScale 保持 1：启动 800ms 后的后台自动巡检（autoCheckNew）还没到点，不会混进请求列表
  const env = bootDlt({ location: PAGES_LOCATION, fetchImpl, FakeDate, realTimers: true, timerScale: 1 });
  const toastWatch = watchToast(env);
  env.getEl('btnUpdate').fire('click');
  await settle(40);

  assert.ok(called.length > 0 && called.every((u) => u.indexOf('latest.json') >= 0), '只应请求 latest.json，实际：' + called.join(', '));
  assert.match(toastWatch.text(), /已是最新.*无需再访问数据源/, '应提示已是最新；实际：' + toastWatch.text());
  const btn = env.getEl('btnUpdate');
  assert.equal(btn.disabled, false, '按钮应复位');
  assert.equal(btn.textContent, '在线更新', '按钮文案应复位');
});

test('在线更新：latest.json 显示有更新一期 → 不短路，仍进入数据源流程', async () => {
  const FakeDate = makeFakeDate('2026-12-27T12:00:00+08:00');
  const called = [];
  const fetchImpl = (url) => {
    called.push(String(url));
    if (String(url).indexOf('latest.json') >= 0) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ dlt: { latest: String(Number(rawData[0][0]) + 1) } }) });
    }
    return Promise.reject(new TypeError('Failed to fetch'));
  };
  const env = bootDlt({ location: PAGES_LOCATION, fetchImpl, FakeDate, realTimers: true, timerScale: 0.1 });
  const toastWatch = watchToast(env);
  env.getEl('btnUpdate').fire('click');
  await settle(120);

  assert.ok(called.some((u) => u.indexOf('latest.json') < 0), 'latest.json 更新时应继续请求数据源，实际：' + called.join(', '));
  assert.doesNotMatch(toastWatch.text(), /无需再访问数据源/, '不应走快速通道；实际：' + toastWatch.text());
  const btn = env.getEl('btnUpdate');
  assert.equal(btn.disabled, false, '按钮应复位');
});

// ---------- 遗漏表列序 ----------

function omitHeadLabels(html) {
  const thead = html.slice(html.indexOf('<thead>'), html.indexOf('</thead>'));
  const labels = [];
  const re = /<th[^>]*>([^<]+)<\/th>/g;
  let m;
  while ((m = re.exec(thead))) labels.push(m[1].replace(/[ ▲▼]+$/, ''));
  return labels;
}

test('遗漏表：桌面宽屏 9 列常规列序，手机窄屏把当前遗漏 / 回补压力 / 状态提前', () => {
  const wide = bootDlt({ matchMedia: WIDE_MM });
  assert.deepEqual(omitHeadLabels(text(wide.getEl('omitFrontTable'))),
    ['号码', '出现次数', '频率', '平均遗漏', '最大遗漏', '遗漏标准差', '当前遗漏', '回补压力', '状态']);
  assert.deepEqual(omitHeadLabels(text(wide.getEl('omitBackTable'))),
    ['号码', '出现次数', '频率', '平均遗漏', '最大遗漏', '遗漏标准差', '当前遗漏', '回补压力', '状态']);

  const narrow = bootDlt({ matchMedia: NARROW_MM });
  const want = ['号码', '当前遗漏', '回补压力', '状态', '出现次数', '频率', '平均遗漏', '最大遗漏', '遗漏标准差'];
  assert.deepEqual(omitHeadLabels(text(narrow.getEl('omitFrontTable'))), want);
  assert.deepEqual(omitHeadLabels(text(narrow.getEl('omitBackTable'))), want);
  // 状态列不可排序（无 data-k），其余列有 data-k；每行仍是 9 个 td
  const head = text(narrow.getEl('omitFrontTable')).slice(0, text(narrow.getEl('omitFrontTable')).indexOf('</thead>'));
  assert.equal((head.match(/data-k="/g) || []).length, 8, '应有 8 个可排序表头');
  assert.ok(!/data-k="status"/.test(head), '状态列不应可排序');
  const firstRow = text(narrow.getEl('omitFrontTable')).match(/<tbody><tr>(.*?)<\/tr>/)[1];
  assert.equal((firstRow.match(/<td[\s>]/g) || []).length, 9, '每行应为 9 列');
});

// ---------- 中奖查询结论前置 ----------

test('中奖查询：未中奖时结论块在最前，紧跟命中行与差一点，奖池 / 公告折叠', () => {
  const env = bootDlt();
  const g = env.getEl;
  const latest = rawData[0];
  const f2 = [latest[2][0], latest[2][1]];
  const extra = [];
  for (let n = 1; n <= 35 && extra.length < 3; n++) if (!latest[2].includes(n) && !f2.includes(n)) extra.push(n);
  const b2 = [];
  for (let n = 1; n <= 12 && b2.length < 2; n++) if (!latest[3].includes(n)) b2.push(n);
  g('ckFront').value = f2.concat(extra).map(Shared.pad2).join(' ');
  g('ckBack').value = b2.map(Shared.pad2).join(' ');
  g('ckTerm').value = latest[0];
  g('btnCheck').fire('click');
  const out = text(g('ckResult'));

  assert.match(out, /ck-verdict ck-verdict-lose/, '应输出未中奖结论块');
  assert.match(out, /这注没有中奖/);
  const iVerdict = out.indexOf('ck-verdict');
  const iHit = out.indexOf('ck-hitline');
  const iNear = out.indexOf('ck-near');
  assert.ok(iVerdict >= 0 && iHit > iVerdict && iNear > iHit, '顺序应为 结论 → 命中行 → 差一点');
  assert.ok(out.indexOf('本期奖池') > iNear, '奖池 / 公告应排在结论之后');
  assert.match(out, /<details class="ck-more"><summary>本期奖池 \/ 销量 \/ 官方公告<\/summary>/, '奖池与公告应折叠');
  assert.doesNotMatch(out, /<h4[^>]*>.*中奖结果/, '不再用旧的分段标题');
});

test('中奖查询：中奖时结论块显示奖级与净赚，明细折叠展开', () => {
  const env = bootDlt();
  const g = env.getEl;
  const latest = rawData[0];
  // 直接命中当期全部号码（一等奖）
  g('ckFront').value = latest[2].map(Shared.pad2).join(' ');
  g('ckBack').value = latest[3].map(Shared.pad2).join(' ');
  g('ckTerm').value = latest[0];
  g('btnCheck').fire('click');
  const out = text(g('ckResult'));

  assert.match(out, /ck-verdict ck-verdict-win/, '应输出中奖结论块');
  assert.match(out, /ck-v-badge">中奖</);
  assert.match(out, /奖级明细（\d+ 个奖级）/);
  assert.match(out, /<details class="ck-more" open><summary>奖级明细/, '中奖时明细应默认展开');
  assert.match(out, /ck-hitline/);
  assert.ok(out.indexOf('ck-verdict') < out.indexOf('ck-against') && out.indexOf('ck-against') < out.indexOf('ck-hitline'), '顺序应为 结论 → 开奖行 → 命中行');
  assert.match(out, /固定奖合计/);
});

// ---------- 奖金卡 / 记录分页 ----------

test('奖金面板：加权返奖率置顶并带口径副标题，共 7 张卡', () => {
  const env = bootDlt();
  const html = text(env.getEl('prizeStats'));
  ['加权返奖率', '单期返奖率均值', '返奖率中位数', '返奖率区间', '一等奖中奖注数合计', '有公告的期数'].forEach((k) => {
    assert.ok(html.includes(k), '奖金卡缺少 ' + k);
  });
  assert.equal((html.match(/class="mini-stat"/g) || []).length, 7, '奖金卡应为 7 张');
  assert.match(html, /加权返奖率<\/div><div class="v big">[\d.]+%<\/div><div class="s">全部期次派奖总额 ÷ 销量总额/);
  assert.match(html, /单期返奖率均值<\/div><div class="v ">[\d.]+%<\/div><div class="s">每期返奖率的简单平均/);
});

test('历史记录：默认每页 20 条，切换每页 50 条生效', () => {
  const env = bootDlt();
  const g = env.getEl;
  const count = (html) => (html.match(/data-issue="/g) || []).length;
  assert.equal(count(text(g('recordTable'))), 20, '默认应渲染 20 行');
  assert.match(g('pageInfo').textContent, /^第 1 \/ \d+ 页，共 \d+ 期/, '分页信息应存在');

  const sel = g('recordCount');
  sel.value = '50';
  sel.fire('change');
  assert.equal(count(text(g('recordTable'))), 50, '切换后应渲染 50 行');
});

// ---------- 插件中心 ----------

test('插件中心：卡片技术信息折叠进「技术详情」，停用提示带「撤销」', () => {
  const storage = {};
  const env = bootDlt({ storage });
  const panel = env.getEl('pluginRegistry');
  const html = text(panel);
  assert.ok(html.includes('<details class="wb-plugin-more"><summary>技术详情</summary>'), '插件卡应有技术详情折叠');
  // 卡片主区域（折叠前）不应直接露出插件 ID 与声明权限
  const firstCard = html.slice(html.indexOf('<article class="wb-plugin-card'), html.indexOf('</article>') + 10);
  const mainPart = firstCard.slice(0, firstCard.indexOf('<details class="wb-plugin-more">'));
  assert.ok(!/class="wb-plugin-stat"/.test(mainPart), '渲染耗时不应在主区域直接显示');
  assert.ok(!/wb-plugin-tag-dep/.test(mainPart), '依赖标签应在技术详情内');
  const morePart = firstCard.slice(firstCard.indexOf('<details class="wb-plugin-more">'));
  assert.match(morePart, /wb-plugin-id">[a-z-]+ · v[\d.]+/, '技术详情内应有 ID · 版本');
  assert.match(morePart, /最近渲染|按需交互/, '技术详情内应有渲染统计');

  // 停用：toast 带「撤销」操作，点了能直接恢复
  const toastWatch = watchToast(env);
  panel.fire('click', { target: { closest: () => ({ getAttribute: (n) => (n === 'data-plugin-toggle' ? 'history-records' : null) }) } });
  assert.match(toastWatch.text(), /已停用/, '停用应有 toast');
  const acts = toastWatch.actions();
  assert.ok(acts.length > 0, '停用 toast 应带操作按钮');
  assert.equal(acts[acts.length - 1].textContent, '撤销', '操作按钮应为「撤销」');
  assert.deepEqual(JSON.parse(storage['dlt_plugins_v1']), ['history-records']);

  acts[acts.length - 1].fire('click');
  assert.deepEqual(JSON.parse(storage['dlt_plugins_v1']), [], '点撤销后应恢复启用');
  assert.match(text(panel), /9 \/ 9 个运行中/, '撤销后计数应恢复');
});

test('数据诊所：主区只留本地校验与问题数，规则版本 / 快照来源折叠进技术细节', () => {
  const env = bootDlt();
  env.getEl('btnDataHealth').fire('click');
  const html = text(env.getEl('dmQuality'));
  assert.ok(html.includes('<details class="dm-more"><summary>技术细节：规则版本 / 快照来源 / 缺失统计</summary>'), '应有技术细节折叠');
  const mainPart = html.slice(0, html.indexOf('<details class="dm-more">'));
  assert.ok(!/规则版本/.test(mainPart), '主区不应直接展示规则版本');
  assert.match(mainPart, /本地校验/);
  assert.match(mainPart, /发现的问题/);
  assert.match(html.slice(html.indexOf('<details class="dm-more">')), /快照来源/);
});

// ---------- 文案中文化 / 数据加载失败 ----------

test('分享图与规则副标题中文化；数据加载失败有重试按钮且无命令行提示', () => {
  const shareSrc = fs.readFileSync(path.join(ROOT, 'js/game-share.js'), 'utf8');
  ['SHARE CARD', 'NEXT DRAW', 'OTHER TICKETS', 'PICK · 推荐组合', 'SCORE ·', 'github.com'].forEach((k) => {
    assert.ok(!shareSrc.includes(k), '分享图不应残留：' + k);
  });
  assert.ok(shareSrc.includes('数据截至') && shareSrc.includes('下期开奖'), '分享图应有中文标签');
  const rulesSrc = fs.readFileSync(path.join(ROOT, 'js/game-rules.js'), 'utf8');
  assert.ok(!/SUPER LOTTO|DOUBLE COLOR BALL/.test(rulesSrc), '规则副标题不应残留英文');
  assert.ok(rulesSrc.includes("'历史开奖数据分析 · 研究分享'"), '规则副标题应为中文');

  const appSrc = fs.readFileSync(path.join(ROOT, 'js/game-app.js'), 'utf8');
  assert.ok(appSrc.includes('id="btnLoadRetry"') && appSrc.includes('重新加载数据'), '数据加载失败应提供重新加载按钮');
  const failBlock = appSrc.slice(appSrc.indexOf('function showLoadError'), appSrc.indexOf('function showLoadError') + 1800);
  assert.ok(!/node update/i.test(failBlock), '加载失败提示不应让用户去敲命令');
  assert.match(failBlock, /location\.reload\(\)/, '重试加载成功后应刷新页面');
});

test('奖池 / 销量走势传入 yMin:0；遗漏表内存 / 窄屏下表格渲染不抛错', () => {
  const appSrc = fs.readFileSync(path.join(ROOT, 'js/game-app.js'), 'utf8');
  const poolBlock = appSrc.slice(appSrc.indexOf("Charts.register($('chartPool')"), appSrc.indexOf("Charts.register($('chartPool')") + 900);
  assert.match(poolBlock, /yMin:\s*0/, '奖池走势应传 yMin:0');
  const salesBlock = appSrc.slice(appSrc.indexOf("Charts.register($('chartSales')"), appSrc.indexOf("Charts.register($('chartSales')") + 700);
  assert.match(salesBlock, /yMin:\s*0/, '销量走势应传 yMin:0');
});