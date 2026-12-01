/*
 * 中彩网开奖数据浏览器抓取器（可选组件）
 *
 * 为什么需要它：
 *   GitHub Actions / 海外机房 IP 会被体彩官网与中彩网接口的 WAF 拦截
 *   （官网返回 567 拦截页，jc.zhcw.com 直接 RST）。但中彩网页面本身可以打开，
 *   且浏览器内的 fetch 能带齐 WAF 需要的 TLS 指纹与 Cookie。
 *   因此用无头 Chromium 打开中彩网后，在页面上下文里请求其公开 JSON 接口。
 *
 * 依赖：playwright（仅 CI / 本地兜底时安装，不影响项目零依赖运行）
 *   npm i --no-save playwright && npx playwright install chromium
 *
 * 用法：
 *   node tools/zhcw-browser-fetch.js --pages=3 > zhcw.json
 *   node tools/zhcw-browser-fetch.js --all --out=zhcw-all.json
 */
'use strict';

// v1.5.1：保留浏览器上下文抓取，CI 排队诊断用提交标记。
const API = 'https://jc.zhcw.com/port/client_json.php';
const WARMUP = 'https://www.zhcw.com/kjxx/dlt/';
const LOTTERY_ID = 281;   // 中彩网：超级大乐透
const PAGE_SIZE = 100;

function arg(name, def) {
  const hit = process.argv.slice(2).find((a) => a === '--' + name || a.startsWith('--' + name + '='));
  if (!hit) return def;
  const eq = hit.indexOf('=');
  return eq < 0 ? true : hit.slice(eq + 1);
}

async function launch() {
  let chromium;
  try {
    ({ chromium } = require('playwright'));
  } catch (e) {
    throw new Error('未安装 playwright：请执行 npm i --no-save playwright && npx playwright install chromium');
  }
  const executablePath = process.env.CHROMIUM_PATH || undefined;
  return chromium.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-blink-features=AutomationControlled']
  });
}

/**
 * 抓取中彩网大乐透历史开奖（原始 JSON 记录，最新在前）
 * @param {{pages?:number, onProgress?:function}} opts pages=0/省略 表示抓全部
 * @returns {Promise<{total:number, rows:object[]}>}
 */
async function fetchZhcx(opts) {
  opts = opts || {};
  const maxPages = Math.max(0, Number(opts.pages) || 0);
  const browser = await launch();
  try {
    const context = await browser.newContext({
      locale: 'zh-CN',
      timezoneId: 'Asia/Shanghai',
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36'
    });
    const page = await context.newPage();
    page.setDefaultTimeout(90000);
    await page.goto(WARMUP, { waitUntil: 'domcontentloaded', timeout: 60000 });
    // 等待 WAF 挑战 / 页面脚本就绪
    await page.waitForTimeout(1500);

    const data = await page.evaluate(async ({ api, warmup, lotteryId, pageSize, maxPages, onProgress }) => {
      async function get(pageNo) {
        const url = api + '?transactionType=10001001&lotteryId=' + lotteryId +
          '&issueCount=3000&type=0&pageNum=' + pageNo + '&pageSize=' + pageSize + '&tt=' + Math.random();
        let lastErr = null;
        for (let attempt = 0; attempt < 4; attempt++) {
          try {
            const res = await fetch(url);
            const text = await res.text();
            if (text) {
              const json = JSON.parse(text);
              if (json && Array.isArray(json.data)) return json;
              lastErr = new Error(json && json.message ? json.message : '接口返回异常');
            } else {
              lastErr = new Error('接口返回空内容（可能被 WAF 拦截）');
            }
          } catch (e) { lastErr = e; }
          await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
        }
        throw new Error('第 ' + pageNo + ' 页抓取失败：' + (lastErr && lastErr.message));
      }

      const first = await get(1);
      const total = Number(first.total) || 0;
      const pages = maxPages ? Math.min(maxPages, Number(first.pages) || 1) : (Number(first.pages) || 1);
      let rows = first.data.slice();
      if (typeof onProgress === 'function') onProgress(1, pages, rows.length, total);
      for (let p = 2; p <= pages; p++) {
        const j = await get(p);
        rows = rows.concat(j.data);
        if (typeof onProgress === 'function') onProgress(p, pages, rows.length, total);
      }
      return { total: total, rows: rows };
    }, { api: API, warmup: WARMUP, lotteryId: LOTTERY_ID, pageSize: PAGE_SIZE, maxPages, onProgress: null });

    return data;
  } finally {
    await browser.close();
  }
}

if (require.main === module) {
  const all = !!arg('all', false);
  const pages = all ? 0 : Number(arg('pages', 3));
  const out = arg('out', '');
  fetchZhcx({ pages }).then((r) => {
    const text = JSON.stringify(r);
    if (out) require('fs').writeFileSync(out, text);
    else process.stdout.write(text);
    console.error('已抓取 ' + r.rows.length + ' 条（total=' + r.total + '）');
  }).catch((e) => { console.error('失败：' + e.message); process.exit(1); });
}

module.exports = { fetchZhcx: fetchZhcx };
