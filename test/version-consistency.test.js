/*
 * 版本一致性测试：package.json 是唯一版本来源。
 * 两个 HTML 的本地脚本 / 样式引用、Service Worker 缓存名必须与 package.json 保持一致，
 * 且 HTML 引用的本地脚本都必须被 sw.js 的 ASSETS 预缓存（离线可用）。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const VERSION = pkg.version;
const HTML_FILES = ['大乐透历史数据分析.html', '双色球历史数据分析.html'];

test('package.json 版本号格式合法', () => {
  assert.match(VERSION, /^\d+\.\d+\.\d+$/);
});

test('sw.js 缓存名与 package.json 版本一致', () => {
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const m = sw.match(/const CACHE = 'dlt-cache-v([^']+)';/);
  assert.ok(m, '未找到 CACHE 常量');
  assert.equal(m[1], VERSION, '请运行 node tools/stamp-version.js');
});

for (const file of HTML_FILES) {
  test(`${file} 引用的本地 js/css 全部带当前版本号`, () => {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const refs = []
      .concat([...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map((m) => m[1]))
      .concat([...html.matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*\bhref="([^"]+)"/g)].map((m) => m[1]))
      .filter((r) => !/^(https?:)?\/\//.test(r));
    assert.ok(refs.length >= 10, '本地资源数量异常: ' + refs.length);
    for (const ref of refs) {
      const clean = ref.split('?')[0];
      assert.ok(fs.existsSync(path.join(ROOT, clean)), '缺少资源文件：' + ref);
      assert.equal(ref, clean + '?v=' + VERSION, '资源版本不一致：' + ref);
    }
  });

  test(`${file} 引用的本地脚本都在 sw.js 预缓存清单里`, () => {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const scripts = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)]
      .map((m) => m[1].split('?')[0])
      .filter((r) => !/^(https?:)?\/\//.test(r));
    for (const src of scripts) {
      assert.ok(sw.includes("'./" + src + "'"), 'sw.js ASSETS 缺少：' + src);
    }
    assert.ok(sw.includes("'./css/styles.css'"), 'sw.js ASSETS 缺少 css/styles.css');
  });

  test(`${file} 页面可见版本、仓库地址与合规提醒完整`, () => {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const meta = html.match(/<meta\s+name="version"\s+content="([^"]+)"/);
    const footer = html.match(/<span\b[^>]*class="[^"]*site-version[^"]*"[^>]*>v([^<]+)</);
    assert.ok(meta, '缺少 meta[name=version]');
    assert.ok(footer, '缺少页脚可见版本号');
    assert.equal(meta[1], VERSION, 'meta 版本与 package.json 不一致');
    assert.equal(footer[1], VERSION, '页脚版本与 package.json 不一致');
    assert.match(html, /github\.com\/HA0329\/DaLeTou-Analysis/, '页脚缺少项目仓库地址');
    for (const kw of ['不构成任何彩票投注建议', '中奖预测', '理性参与', '未满 18 周岁']) {
      assert.match(html, new RegExp(kw), '合规提醒缺少：' + kw);
    }
  });
}

test('页面内不残留旧版本查询参数', () => {
  for (const file of HTML_FILES) {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const vs = [...html.matchAll(/\?v=([^"'&]+)/g)].map((m) => m[1]);
    for (const v of vs) assert.equal(v, VERSION, file + ' 残留旧版本 ?v=' + v);
  }
});
