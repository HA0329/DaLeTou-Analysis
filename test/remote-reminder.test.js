/*
 * 三种运行形态的契约：
 * - file://：只读 latest.json，发现新数据只提醒；点击只写浏览器缓存。
 * - localhost + AUTO_UPDATE=1：本机定时更新并写回数据文件。
 * - GitHub Pages：Actions 更新 data.js / ssq-data.js / latest.json。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

// 通用实现在 js/game-app.js，各彩种页面差异在薄配置 js/{dlt,ssq}-app.js
const sharedApp = read('js/game-app.js');
const apps = {
  '大乐透': sharedApp + '\n' + read('js/dlt-app.js'),
  '双色球': sharedApp + '\n' + read('js/ssq-app.js')
};

for (const [name, code] of Object.entries(apps)) {
  test(`${name}：file:// 只读检查云端 latest.json`, () => {
    assert.match(code, /REMOTE_LATEST_URL/);
    assert.match(code, /latest\.json/);
    assert.match(code, /function checkRemoteLatest\(\)/);
    assert.match(code, /function applyRemoteUpdate\(\)/);
    assert.match(code, /location\.protocol === 'file:'[\s\S]{0,120}checkRemoteLatest\(\)/,
      'file:// 分支应调用只读检查，而不是直接 return');
    assert.match(code, /已写入浏览器缓存，本地/);
    if (name === '大乐透') {
      assert.match(code, /本地文件模式不能写回/);
      assert.match(read('js/dlt-app.js'), /data\.js/);
    }
  });
}

test('本地服务器有 AUTO_UPDATE 定时器、锁和日志', () => {
  const server = read('server.js');
  assert.match(server, /AUTO_UPDATE/);
  assert.match(server, /function maybeAutoUpdate\(\)/);
  assert.match(server, /function runAutoUpdate\(/);
  assert.match(server, /auto-update\.log/);
  assert.match(server, /auto-update\.lock/);
  assert.match(server, /autoUpdate: \{ enabled: AUTO_UPDATE, state: autoState \}/);
});

test('启动页面.bat 默认开启本机自动更新', () => {
  const bat = read('启动页面.bat');
  assert.match(bat, /if not defined AUTO_UPDATE set AUTO_UPDATE=1/);
});

test('Actions 更新数据后生成并提交 latest.json', () => {
  for (const file of ['.github/workflows/update-data.yml', '.github/workflows/update-ssq-data.yml']) {
    const yml = read(file);
    assert.match(yml, /node tools\/write-latest\.js/);
    assert.match(yml, /latest\.json/);
  }
});

test('latest.json 会被提交，不被 .gitignore 忽略', () => {
  const ignore = read('.gitignore');
  assert.doesNotMatch(ignore, /^latest\.json$/m);
  assert.ok(fs.existsSync(path.join(ROOT, 'latest.json')));
});
