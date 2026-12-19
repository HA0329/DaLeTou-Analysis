#!/usr/bin/env node
/*
 * 统一给静态资源打版本号（零构建方案里的“构建期”步骤）
 *
 * 做四件事（版本号唯一来源：package.json 的 version）：
 *   1. 两个 HTML 里所有本地 js / css 资源引用都带上 ?v=<version>（旧的 ?v= 会被覆盖）
 *   2. HTML 的 meta version 与页脚可见版本号同步为 <version>
 *   3. sw.js 的 CACHE 名称写成 dlt-cache-v<version>
 *   4. 没有任何其它需要手改的版本号
 *
 * 用法：
 *   node tools/stamp-version.js           按 package.json 当前版本重写
 *   node tools/stamp-version.js --check   只检查是否一致，不一致时退出码 1
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const VERSION = PKG.version;
const CHECK = process.argv.includes('--check');
const HTML_FILES = ['大乐透历史数据分析.html', '双色球历史数据分析.html'];

function stampHtml(html, version) {
  // <script ... src="xxx.js(?:?v=...)?"> 与 <link rel="stylesheet" href="xxx.css(?:?v=...)">
  return html
    .replace(/(<script\b[^>]*\bsrc=")([^"]+?\.js)(?:\?v=[^"]*)?"/g, (m, pre, file) => {
      if (/^(https?:)?\/\//.test(file)) return m;
      return pre + file + '?v=' + version + '"';
    })
    .replace(/(<link\b[^>]*\brel="stylesheet"[^>]*\bhref=")([^"]+?\.css)(?:\?v=[^"]*)?"/g, (m, pre, file) => {
      if (/^(https?:)?\/\//.test(file)) return m;
      return pre + file + '?v=' + version + '"';
    })
    .replace(/(<meta\s+name="version"\s+content=")[^"]+(")/, '$1' + version + '$2')
    .replace(/(<span\b[^>]*class="[^"]*site-version[^"]*"[^>]*>v)[^<]+(<)/, '$1' + version + '$2');
}

function stampSw(code, version) {
  return code.replace(/(const CACHE = 'dlt-cache-v)[^']+(';)/, '$1' + version + '$2');
}

let changed = 0;
for (const f of HTML_FILES) {
  const file = path.join(ROOT, f);
  const before = fs.readFileSync(file, 'utf8');
  const after = stampHtml(before, VERSION);
  if (after !== before) {
    changed++;
    if (CHECK) console.error('版本不一致：' + f);
    else fs.writeFileSync(file, after, 'utf8');
  }
}

const swFile = path.join(ROOT, 'sw.js');
const swBefore = fs.readFileSync(swFile, 'utf8');
const swAfter = stampSw(swBefore, VERSION);
if (swAfter !== swBefore) {
  changed++;
  if (CHECK) console.error('版本不一致：sw.js 的 CACHE');
  else fs.writeFileSync(swFile, swAfter, 'utf8');
}

if (CHECK) {
  if (changed) {
    console.error('请运行 node tools/stamp-version.js 统一到 v' + VERSION);
    process.exit(1);
  }
  console.log('资源版本一致：v' + VERSION);
} else {
  console.log((changed ? '已更新 ' + changed + ' 个文件的资源版本' : '资源版本已一致') + '：v' + VERSION);
}