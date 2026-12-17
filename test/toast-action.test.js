/*
 * 提示条操作按钮契约：
 * 1) .toast 容器默认 pointer-events:none，操作按钮必须单独恢复命中；
 * 2) 自动检查到的新数据必须缓存下来，点击「立即更新」直接应用，不能再次请求。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const css = fs.readFileSync(path.join(ROOT, 'css/styles.css'), 'utf8');
const sharedApp = fs.readFileSync(path.join(ROOT, 'js/game-app.js'), 'utf8');
const apps = {
  '大乐透': sharedApp + '\n' + fs.readFileSync(path.join(ROOT, 'js/dlt-app.js'), 'utf8'),
  '双色球': sharedApp + '\n' + fs.readFileSync(path.join(ROOT, 'js/ssq-app.js'), 'utf8')
};

test('提示条操作按钮在显示时可被点击', () => {
  assert.match(css, /\.toast\s*\{[^}]*pointer-events:\s*none/s,
    '.toast 应保持 pointer-events:none，避免遮挡页面');
  assert.match(css, /\.toast\.show\s+\.toast-btn\s*\{[^}]*pointer-events:\s*auto/s,
    '提示条显示时，操作按钮必须单独恢复 pointer-events:auto');
});

for (const [name, code] of Object.entries(apps)) {
  test(`${name}：自动检查的新数据直接应用，不再二次请求`, () => {
    assert.match(code, /var pendingUpdate = null;/, '应声明 pendingUpdate');
    assert.match(code, /function applyPendingUpdate\(\)/, '应有 applyPendingUpdate');
    assert.match(code, /onClick:\s*applyPendingUpdate/, '提示条应立即应用已抓取数据');
    assert.match(code, /b\.textContent = '处理中…'/, '点击后按钮应有即时反馈');
  });
}
