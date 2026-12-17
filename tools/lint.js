#!/usr/bin/env node
/*
 * 零依赖语法检查：对根目录脚本、js/ 与 tools/ 下全部 .js 运行 `node --check`。
 * 新增脚本不需要再手工追加到 package.json 的 lint 列表。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');

function listJs(dir, recursive) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (recursive) out.push(...listJs(full, true));
    } else if (entry.name.endsWith('.js')) {
      out.push(full);
    }
  }
  return out;
}

const files = [
  'server.js', 'update.js', 'update-ssq.js', 'sw.js'
].map((f) => path.join(ROOT, f))
  .concat(listJs(path.join(ROOT, 'js'), false))
  .concat(listJs(path.join(ROOT, 'tools'), false))
  .filter((f) => fs.existsSync(f));

let failed = 0;
for (const f of files) {
  try {
    execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
  } catch (e) {
    failed++;
    console.error('语法检查失败：' + path.relative(ROOT, f));
    if (e.stderr) console.error(String(e.stderr));
  }
}

if (failed) {
  process.exit(1);
}
console.log('语法检查通过：' + files.length + ' 个脚本');