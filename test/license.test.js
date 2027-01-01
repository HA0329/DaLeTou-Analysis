/*
 * 协议契约测试（v3.3.1 起：MIT → PolyForm Noncommercial 1.0.0，禁止商用）
 * 防止 LICENSE / package.json / README / 页面页脚任意一处回退成允许商用的宽松协议。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('LICENSE：PolyForm Noncommercial 1.0.0 官方全文 + Required Notice，不再是 MIT', () => {
  const lic = read('LICENSE');
  assert.ok(lic.startsWith('# PolyForm Noncommercial License 1.0.0'), 'LICENSE 标题应为 PolyForm Noncommercial 1.0.0');
  assert.ok(lic.includes('https://polyformproject.org/licenses/noncommercial/1.0.0'), '应保留官方协议 URL');
  assert.match(lic, /^Required Notice: Copyright \(c\) 2026 HA0329 \(https:\/\/github\.com\/HA0329\/DaLeTou-Analysis\)$/m, '应有 Required Notice 版权行');
  // 关键条款段落齐全
  ['Acceptance', 'Copyright License', 'Distribution License', 'Notices', 'Changes and New Works License', 'Patent License',
    'Noncommercial Purposes', 'Personal Uses', 'Noncommercial Organizations', 'Fair Use', 'No Other Rights', 'Patent Defense',
    'Violations', 'No Liability', 'Definitions'].forEach((h) => {
    assert.ok(lic.includes('## ' + h), 'LICENSE 缺少条款段落：' + h);
  });
  assert.ok(lic.includes('Any noncommercial purpose is a permitted purpose.'), '应保留「非商业目的」核心许可句');
  // 旧 MIT 文本特征不应残留
  assert.ok(!/MIT License/.test(lic), 'LICENSE 不应残留 MIT');
  assert.ok(!/Permission is hereby granted, free of charge/.test(lic), 'LICENSE 不应残留 MIT 授权句');
  assert.ok(!/without restriction.*sell copies/i.test(lic), 'LICENSE 不应残留允许出售的表述');
  assert.ok(!/sublicense/.test(lic.replace(/These terms do not allow you to sublicense or transfer any of your licenses to anyone else/g, '')),
    '除「No Other Rights」否定句外不应出现 sublicense 授权');
});

test('package.json：license 为 SPDX PolyForm-Noncommercial-1.0.0，且与版本 3.3.1 对齐', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.license, 'PolyForm-Noncommercial-1.0.0', 'package.json license 字段应为 PolyForm-Noncommercial-1.0.0');
  assert.notEqual(pkg.license, 'MIT');
  assert.ok(Number(pkg.version.split('.')[1]) >= 3 && Number(pkg.version.split('.')[2]) >= 1, '协议变更后版本应 ≥ 3.3.1，实际：' + pkg.version);
});

test('README 与两个页面：明确写出禁止商用，并去掉 MIT 链接', () => {
  const readme = read('README.md');
  assert.ok(readme.includes('PolyForm Noncommercial License 1.0.0'), 'README 应注明 PolyForm Noncommercial 1.0.0');
  assert.ok(readme.includes('禁止商用') && readme.includes('禁止**：任何商业用途'), 'README 应写清禁止商业用途');
  assert.ok(readme.includes('商业授权'), 'README 应说明如何取得商业授权');
  assert.ok(!readme.includes('[MIT](./LICENSE)'), 'README 不应再链接 MIT 协议');
  assert.ok(!/^\[MIT\]/m.test(readme), 'README 不应单独出现 [MIT]');

  ['大乐透历史数据分析.html', '双色球历史数据分析.html'].forEach((f) => {
    const html = read(f);
    assert.equal((html.match(/class="legal-note license-note"/g) || []).length, 1, f + '：页脚应有且仅有一条许可声明');
    assert.ok(html.includes('PolyForm Noncommercial License 1.0.0'), f + '：页脚应写明协议名');
    assert.ok(html.includes('禁止任何商业用途'), f + '：页脚应写明禁止商用');
    assert.ok(html.includes('https://github.com/HA0329/DaLeTou-Analysis/blob/main/LICENSE'), f + '：许可声明应链接到仓库 LICENSE');
    assert.ok(!/\bMIT\b/.test(html), f + '：页面不应残留 MIT 字样');
  });
});