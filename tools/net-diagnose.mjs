/* 临时网络诊断脚本：确认 GitHub Actions runner 能否访问各彩票数据源 */
const SP = 'https://webapi.sporttery.cn/gateway/lottery/getHistoryPageListV1.qry?gameNo=85&provinceId=0&pageSize=3&isVerify=1&pageNo=1';
const targets = [
  ['体彩官网API', SP, { Referer: 'https://static.sporttery.cn/', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36' }],
  ['体彩官网API(裸UA)', SP, { 'User-Agent': 'Mozilla/5.0' }],
  ['体彩官网API(curl UA)', SP, { 'User-Agent': 'curl/8.5.0' }],
  ['体彩官网API(无UA)', SP, {}],
  ['17500数据', 'https://www.17500.cn/getData/dlt.TXT', { 'User-Agent': 'Mozilla/5.0' }],
  ['网易彩票', 'https://caipiao.163.com/award/dlt/', { 'User-Agent': 'Mozilla/5.0' }],
  ['中彩网详情', 'https://www.zhcw.com/kjxx/dlt/kjxq/?issue=26137', { 'User-Agent': 'Mozilla/5.0' }],
  ['新浪走势120', 'https://match.lottery.sina.com.cn/lotto/pc_zst/index?lottoType=dlt&actionType=chzs&type=120&dpc=1', { 'User-Agent': 'Mozilla/5.0' }],
  ['Jina读体彩', 'https://r.jina.ai/' + SP, {}],
  ['allorigins代理', 'https://api.allorigins.win/raw?url=' + encodeURIComponent(SP), {}],
  ['codetabs代理', 'https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent(SP), {}],
  ['corsfix代理', 'https://proxy.corsfix.com/?' + SP, {}],
  ['corsproxy.io', 'https://corsproxy.io/?url=' + encodeURIComponent(SP), {}],
  ['百度(对照)', 'https://www.baidu.com/', {}],
  ['GitHub(对照)', 'https://api.github.com/', {}]
];
const out = ['# 网络诊断 ' + new Date().toISOString(), ''];
for (const [name, url, headers] of targets) {
  const t0 = Date.now();
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
    const text = await res.text();
    out.push(`## ${name}\n- status: ${res.status}\n- time: ${Date.now() - t0}ms\n- type: ${res.headers.get('content-type')}\n- len: ${text.length}\n- body: \`${text.slice(0, 180).replace(/`/g, "'").replace(/\s+/g, ' ')}\`\n`);
  } catch (e) {
    out.push(`## ${name}\n- ERROR: ${e.name}: ${e.message}${e.cause ? ' / cause: ' + (e.cause.code || e.cause.message) : ''}\n- time: ${Date.now() - t0}ms\n`);
  }
}
console.log(out.join('\n'));
