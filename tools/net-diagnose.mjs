/* 临时网络诊断脚本：确认 GitHub Actions runner 能否访问各彩票数据源 */
const targets = [
  ['体彩官网API', 'https://webapi.sporttery.cn/gateway/lottery/getHistoryPageListV1.qry?gameNo=85&provinceId=0&pageSize=1&isVerify=1&pageNo=1', { Referer: 'https://static.sporttery.cn/', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36' }],
  ['中彩网API', 'https://jc.zhcw.com/port/client_json.php?transactionType=10001001&lotteryId=281&issueCount=3&type=0&pageNum=1&pageSize=3&tt=0.1', { Referer: 'https://www.zhcw.com/kjxx/dlt/', 'User-Agent': 'Mozilla/5.0' }],
  ['中彩网API第30页', 'https://jc.zhcw.com/port/client_json.php?transactionType=10001001&lotteryId=281&issueCount=3000&type=0&pageNum=30&pageSize=100&tt=0.2', { Referer: 'https://www.zhcw.com/kjxx/dlt/', 'User-Agent': 'Mozilla/5.0' }],
  ['体彩官网首页', 'https://www.sporttery.cn/', {}],
  ['体彩开奖页', 'https://www.lottery.gov.cn/', {}],
  ['中彩网', 'https://www.zhcw.com/kjxx/dlt/', {}],
  ['500彩票', 'https://datachart.500.com/dlt/history/newinc/history.php?limit=5', {}],
  ['新浪彩票', 'https://match.lottery.sina.com.cn/lotto/pc_zst/index?lottoType=dlt&actionType=chzs', {}],
  ['百度(对照)', 'https://www.baidu.com/', {}],
  ['GitHub(对照)', 'https://api.github.com/', {}]
];
const out = ['# 网络诊断 ' + new Date().toISOString(), ''];
for (const [name, url, headers] of targets) {
  const t0 = Date.now();
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(15000) });
    const text = await res.text();
    out.push(`## ${name}\n- status: ${res.status}\n- time: ${Date.now() - t0}ms\n- type: ${res.headers.get('content-type')}\n- len: ${text.length}\n- body: \`${text.slice(0, 220).replace(/`/g, "'").replace(/\s+/g, ' ')}\`\n`);
  } catch (e) {
    out.push(`## ${name}\n- ERROR: ${e.name}: ${e.message}\n- time: ${Date.now() - t0}ms\n`);
  }
}
console.log(out.join('\n'));
