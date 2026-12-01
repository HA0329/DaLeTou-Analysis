# 🎱 大乐透 / 双色球历史开奖数据分析

把中国体育彩票「超级大乐透」和「双色球」的全部历史开奖，做成一个可以自己跑、自己更新、自己验证的**静态数据分析站**。两个彩种各有独立页面与统计引擎，顶栏一键切换。

纯 HTML / CSS / JavaScript，无构建、无第三方运行时依赖；`data.js` 装下 2900+ 期大乐透，`ssq-data.js` 装下 3500+ 期双色球，浏览器打开即用。数据更新由「新浪彩票 → 体彩官网 → 中彩网 → 无头浏览器」四级降级完成，GitHub Actions 每周一 / 三 / 六开奖后自动同步。

> ⚠️ **免责声明**：本项目仅用于数据分析与技术学习。所有统计、走势与「预测」结果**仅供娱乐参考，不构成任何购彩建议**。彩票开奖是独立随机事件，任何号码组合中奖概率相同，请理性购彩、量力而行。

![首页（亮色）](screenshots/desktop-light.png)

---

## 为什么值得看

- **数据是真的**：直接抓取公开开奖接口，按期号去重、排序、校验后才写入；页面上的「数据诊所」可以随时检测数据源是否可用。
- **统计是算的**：频率、遗漏、回补、和值、跨度、结构、重号、012 路、共现、奖金、返奖率、回测，全部在浏览器本地计算，没有预生成图片，也没有「看起来像分析」的随机数。
- **更新是能用的**：GitHub Actions 的海外 runner 访问体彩官网会被 WAF 返回 HTTP 567，访问中彩网接口会被 RST；现在默认走新浪彩票公开接口（`lottoType=201`，逐期详情含奖池 / 销量 / 奖级），实测 Actions 39 秒跑绿，不再「只让任务变绿、数据不动」。
- **双彩种一键切换**：大乐透 35+12 / 5+2 与双色球 33+16 / 6+1 各自独立统计、预测、回测与中奖判定，互不串数据。
- **界面是认真的**：白色 / 浅灰底、红色通栏页头、红蓝强调色，无衬线标题 + 等宽数字，亮 / 暗双主题，吸顶导航、滚动进度、号码球、分享图，一套克制的企业数据产品视觉。

---

## 功能地图

> 以下以功能更全的大乐透页面为主；双色球页面复用同一套视觉与交互，号码范围、奖级、规则和统计口径换成双色球。

### 数据与规则

| 模块 | 说明 |
| --- | --- |
| 🕒 最新一期 | 开奖号码、奖池、销量、完整开奖公告、下次开奖倒计时、数据过期提醒 |
| 🎯 中奖查询 | 支持复式 12+6、追加投注，按 2026 新规 7 奖级判定注数与奖金；输入自动保存，最近 8 次可回填 |
| 📜 玩法规则 | 2026 新规速查：9 奖级 → 7 奖级、奖池 ≥8 亿升级档 |
| 🗂️ 历史记录 | 最新在前，搜索 / 翻页 / 展开公告 / 点击期号填入查询，导出 CSV |

### 走势与统计

| 模块 | 说明 |
| --- | --- |
| 📋 号码走势图 | 近 N 期走势网格，可显示遗漏数，点击号码查看详情 |
| 📊 出现频率 | 前 / 后区频率柱状图 + 热号 / 冷号 TOP10 |
| ⏳ 遗漏分析 | 当前 / 平均 / 最大遗漏、遗漏标准差、回补压力，表头排序 |
| 📈 前区和值 | 和值走势（MA20 / MA50）、档位分布、实际区间占比 vs 理论概率 |
| 📏 跨度与龙头凤尾 | 跨度分布与走势、龙头 / 凤尾频率排行 |
| 📐 结构分布 | 奇偶比、大小比、三区分布与最常见形态 |
| 🔁 重号 · 邻号 · 同尾 | 每期个数分布 + 最近 20 期明细 |
| 🧮 012 路 · AC 值 · 尾数 | 除 3 余数形态、AC 离散度、末位数字频次 |
| 🎱 后区专项 | 后区和值 / 跨度分布与走势、后区频率 |
| 🎯 号码热度矩阵 | 频次深浅着色，点击查看详情 + 滑动窗口出现次数 |
| 🔥 共现热力图 | 35×35 两两同现矩阵，以理论期望为中心的双向色阶 |
| 🔗 高频组合 | 前区两码 / 三码、后区两码 TOP15，连号统计 |
| 🏆 奖金与返奖率 | 平均 / 中位返奖率、一等奖单注奖金走势、各奖级累计 |

### 选号与验证

| 模块 | 说明 |
| --- | --- |
| 🎲 模拟选号 | 随机 / 热号 / 遗漏 / 均衡四种策略，一键复制，可对照最新一期判定每注中奖 |
| 🔮 下一期预测 | 7 种统计方法 + 可配置历史回测（中奖率、平均奖金、显著性、近半 / 早半分段，固定种子可复现，对照纯随机基准） |
| 🖼️ 分享图 | 把当前方法的推荐号码、评分 TOP、回测表现生成 1080×1350 的 PNG，适合发群 / 存档 |

### 体验

- **统计范围一键切换**：全部历史 / 近 2000 / 1000 / 500 / 300 / 100 / 50 期，所有统计与图表即时重算
- **深色 / 浅色主题**：跟随系统偏好，也可手动切换并记忆（快捷键 `T`）
- **数据诊所**：查看当前数据源、最新一期、覆盖期数、数据时间；一键探测体彩官网 / 中彩网是否可用（新浪源仅 Node/CI 使用，浏览器受其 ACAO 限制不展示）
- **响应式 + 单行滚动导航**：22 个分区，手机端不撑高吸顶栏
- **面板可折叠**（状态记忆）、图表悬停数值、`/` 聚焦搜索、`Esc` 关闭弹层、`U` 在线更新
- **PWA 离线可用**：Service Worker 网络优先，断网时回退缓存
- **零依赖**：无 npm 依赖、无构建步骤、无 CDN 外链

---

## 双色球版本

| 项目 | 大乐透 | 双色球 |
| --- | --- | --- |
| 入口 | `大乐透历史数据分析.html` | `双色球历史数据分析.html` |
| 选号 | 前区 35 选 5 + 后区 12 选 2 | 红球 33 选 6 + 蓝球 16 选 1 |
| 开奖 | 周一 / 三 / 六 21:25 | 周二 / 四 / 日 21:15 |
| 奖级 | 7 奖级（含追加、8 亿升级档） | 6 奖级（无追加） |
| 数据 | `data.js`，2955 期 | `ssq-data.js`，3534 期（最近 500 期含奖池 / 销量 / 公告） |
| 自动更新 | `update-data.yml` | `update-ssq-data.yml` |

两页顶栏都有「大乐透 / 双色球」切换控件；切过去是独立页面，但视觉、图表引擎、交互习惯完全一致。双色球数据来自新浪彩票公开接口（`lottoType=101`），列表直接带红球 / 蓝球，最近 500 期再补奖池、销量与奖级。

---

## 数据更新：这次到底修了什么

### 真正的失败原因

GitHub Actions 的 runner 位于海外机房，实测：

- 体彩官网 `webapi.sporttery.cn`：一律返回 **HTTP 567 WAF 拦截页**，换 UA / Referer / curl 都无效
- 中彩网 `jc.zhcw.com`：TLS 握手成功后请求被 **RST**
- 500.com、lottery.gov.cn：同样 567
- `www.zhcw.com` 页面本身 200，但页面里的 JS 仍去请求 `jc.zhcw.com`，一样被 RST
- 无头 Chromium 从 runner 打开中彩网，等待 90 秒后仍失败（run #74 跑了 2 分 9 秒）

另一层问题是「queued」：旧的 `concurrency.group` 被历史排队 run 占住，新触发的更新一直等锁，看起来像 runner 不够用。

### 现在的四级降级

| 层级 | 数据源 | 适用场景 |
| --- | --- | --- |
| 1 | 新浪彩票 `gameOpenList` + `gameOpenInfo`（`lottoType=201`） | GitHub Actions / 海外 IP 默认源；列表取期号，逐期详情补奖池、销量、奖级；只做增量 |
| 2 | 体彩官网 JSON | 国内网络 / 本地服务器，官方字段最全 |
| 3 | 中彩网公开 JSON（`transactionType=10001001&lotteryId=281`） | 官网被 WAF 拦截时；含奖池、销量、完整奖级 |
| 4 | 无头 Chromium 打开中彩网页面，在页面上下文 `fetch` 接口 | 以上都失败时的最后兜底 |

新浪接口的 `Access-Control-Allow-Origin` 只允许 `sina.com.cn`，所以它只在 Node / CI 中使用；浏览器端的「在线更新」仍走官网直连 + 中彩网 JSONP，不依赖第三方 CORS 代理。

### 更新流程

```text
读取现有 data.js
   ↓
探测数据源（新浪 → 官网 → 中彩网 → 浏览器兜底）
   ↓
增量抓取：遇到已存在期号立即停止
   ↓
新浪逐期取详情，补齐奖池 / 销量 / 奖级
   ↓
期号缺口检测：新浪只做增量，缺口自动切到可全量的源
   ↓
去重 / 按期号降序 / 字段与号码范围校验
   ↓
仅当有新数据时写入 data.js（含 DATA_META）
```

`DATA_META` 会记录 `source`、`sourceName`、`count`、`latest`、`latestDate`、`generatedAt`；页面「数据诊所」和页脚都读取它，不再靠猜。

### GitHub Actions

- 定时：每周一 / 三 / 六 **21:45** 与 **23:00**（北京时间），即 UTC `13:45`、`15:00`
- 手动：Actions → `Update Lottery Data` → `Run workflow`，可勾选 `force_full`、指定 `source`
- 并发：`group: update-lottery-data-v2`。旧组被历史 queued run 占死，2026-12-01 起换新组，避免「新 run 一直 queued」
- 依赖：`playwright@1.61.1` + `npx playwright install --with-deps chromium`（仅最后兜底用）
- 命令：`node update.js --json --browser`
- 提交：仅 `data.js` 有变化时提交；push 失败自动 rebase 重试 3 次
- 日志：每一步写入 `$GITHUB_STEP_SUMMARY`，失败时追加 `update-error.log` 摘要
- 实测：2026-12-01 run #75 成功，39 秒；数据 2955 期，最新 26137（2026-11-30）

> `GITHUB_TOKEN` 的 push 不会触发其他 workflow，这是 GitHub 的安全设计；本项目不需要链式触发，Pages 会按 `data.js` 的提交正常重新部署。

---

## 快速开始

### 环境

- Node.js ≥ 18（内置 `fetch`）
- 现代浏览器（Chrome / Edge / Firefox / Safari）
- 无需 `npm install`

### 本地打开

Windows 双击 `启动页面.bat`；或任意平台：

```bash
node server.js            # http://127.0.0.1:8123/
PORT=9000 node server.js  # 自定义端口
```

直接双击 HTML 也能看数据和图表，但浏览器禁止 `file://` 跨域，**在线更新 / 写入数据**需要本地服务器。

### 更新数据

```bash
node update.js                 # 增量更新（新浪 → 官网 → 中彩网）
node update.js --check         # 只检查，不写文件
node update.js --source=sina   # 指定新浪（CI 默认源，仅增量）
node update.js --source=zhcw   # 指定中彩网
node update.js --browser       # 允许无头浏览器兜底（CI 用）
node update.js --full          # 强制全量重建（官网 / 中彩网）

node update-ssq.js             # 双色球增量更新（新浪）
node update-ssq.js --check     # 双色球只检查，不写文件
node update-ssq.js --full      # 双色球全量重建
```

### 测试

```bash
npm test     # 80 项 node:test 用例
npm run lint # 所有 JS 语法检查
```

覆盖：双彩种数据校验 / 合并去重 / 文件往返、统计引擎守恒关系、大乐透 13 个中奖条件与双色球 6 个奖级、复式注数守恒、回测可复现性、两个页面的 HTML/JS id 与锚点契约，以及在最小 DOM 桩里真实执行页面脚本的集成冒烟测试。

---

## 项目结构

```text
大乐透历史数据分析.html     大乐透页面（hero / 22 个面板 / 数据诊所 / 分享图）
双色球历史数据分析.html     双色球页面（独立统计与中奖查询，顶栏一键切换）
index.html                  旧链接跳转页
css/styles.css              设计系统：亮暗主题、响应式、号码球、面板、弹窗
js/dlt-shared.js            通用工具：格式化、转义、数据转换与校验、CSV、可复现随机
js/dlt-sources.js           数据源适配层：新浪 / 官网 / 中彩网 / JSONP / 浏览器兜底 / 健康检查
js/dlt-core.js              统计引擎：computeAll / 预测 / 回测，不碰 DOM
js/dlt-charts.js            轻量 Canvas 图表：柱状 / 折线 / 热力图，DPR 适配与 tooltip
js/dlt-check.js             中奖查询（2026 新规 7 奖级）
js/dlt-share.js             1080×1350 分享图（纯 Canvas）
js/dlt-app.js               大乐透渲染与交互、全局范围、在线更新、数据诊所
js/ssq-shared.js            双色球规则常量、奖级、输入解析、数据校验
js/ssq-core.js              双色球统计引擎：computeAll / 预测 / 回测
js/ssq-check.js             双色球中奖查询（6 奖级，支持复式）
js/ssq-share.js             双色球 1080×1350 分享图
data.js                     大乐透历史开奖数据（自动生成，格式 v3）
ssq-data.js                 双色球历史开奖数据（自动生成，RAW + META）
update-ssq.js               双色球数据更新入口（新浪）
server.js                   本地服务器：静态资源 + 官网代理 + data.js 写回
update.js                   命令行更新入口（多源、增量、浏览器兜底）
tools/zhcw-browser-fetch.js Playwright 抓取器（仅 CI / 本地兜底安装）
sw.js / manifest.webmanifest PWA
test/                       node:test 测试套件
screenshots/                界面截图
.github/workflows/          update-data.yml / update-ssq-data.yml / pages.yml
```

### 数据格式

```js
var RAW_DATA = [
  ["26137", "2026-11-30", [1,6,10,17,26], [2,5], 804357888, 332000000,
    [["一等奖", 2, 10000000], ...]],
  // ...
];
var DATA_META = {
  version: 3,
  source: "sporttery",
  sourceName: "中国体育彩票官网",
  count: 2955,
  latest: "26137",
  latestDate: "2026-11-30",
  generatedAt: "2026-12-01T..."
};
```

- 奖池为当期开奖后滚存金额，下一期开奖前奖池即上一期的该值（决定固定奖是否按 8 亿升级档兑付）
- 早期期次官网未公布奖池 / 销量 / 公告明细，对应字段为空数组或 0，统计时已剔除
- 不要手动编辑 `data.js`；`update.js` 写入前会备份，写出后会重读自校验

---

## 架构说明

### 脚本加载顺序

```text
data.js → dlt-shared.js → dlt-sources.js → dlt-core.js → dlt-charts.js → dlt-check.js → dlt-share.js → dlt-app.js
```

`test/dom-contract.test.js` 会锁定这个顺序与依赖关系。

### 新增面板

1. HTML 加 `<section class="panel" id="xxx" data-sec="xxx">` 与导航 `<a href="#xxx" data-sec="xxx">`
2. `dlt-app.js` 的 `renderAll()` 里加 `buildXxx()`
3. 契约测试会校验 id / 锚点一一对应、canvas 是否有 `.chart-tip`

### 新增图表

```html
<canvas id="myChart"></canvas>
<div class="chart-tip"></div>
```

```js
Charts.register(canvas, () => Charts.bar(canvas, { ... }));
```

重绘（窗口缩放、主题切换、面板展开）由图表引擎统一处理。

### 新增数据源

在 `js/dlt-sources.js` 里实现 `{ id, name, fetchPage(page, opts) }` 并加入 `SOURCE_ORDER`；返回统一的 `{ total, list }`，映射成 `[期号, 日期, 前区, 后区, 奖池, 销量, 公告]` 后交给 `Shared.assertRows` 校验。页面与 CLI 会自动按顺序降级。

---

## 界面

| 亮色 | 暗色 |
| --- | --- |
| ![亮色首页](screenshots/desktop-light.png) | ![暗色首页](screenshots/desktop-dark.png) |

<p align="center">
  <img src="screenshots/mobile-light.png" alt="移动端" width="320">
</p>

更多分区截图见 `screenshots/`。

---

## 常见问题

**Q：页面上的「在线更新」和 GitHub Actions 是什么关系？**
A：页面更新只影响你当前浏览器的 `localStorage` 缓存；Actions 更新的是仓库里的 `data.js`。前者让你立刻看到最新数据，后者让所有访客打开页面时就有较新的兜底数据。

**Q：为什么官网接口在本地能用，GitHub Actions 却失败？**
A：官网对机房 / 海外 IP 做了 WAF 拦截（HTTP 567）。CI 现在默认走新浪彩票公开接口；新浪不可用时才依次切官网、中彩网、无头浏览器。

**Q：数据源之间字段不一致怎么办？**
A：新增期次优先使用新浪（逐期详情与官网 26137 期逐字段一致）；新浪不可用时用官网 / 中彩网。中彩网老期次的奖池 / 销量 / 奖级与官网存在少量差异，因此只对新增期使用，不轻易全量覆盖历史。所有写入前都会经过 `assertRows` 校验。

**Q：为什么分享图里的回测数据是「—」？**
A：先在「下一期预测」面板点一次「历史回测」，再生成分享图；回测结果只存在于当前页面会话，不会上传。

---

## 版本

### v1.6（本次）

- **视觉回归企业简约风**：去掉米色 / 纸感 / 香槟金 / 宋体，改为白底、浅灰分区、红色通栏页头、红蓝强调色；保留亮暗双主题、号码球、滚动进度与分享图
- **分享图重绘**：白底报告卡 + 深蓝品牌头 + 红蓝号码球，同步去掉米色与衬线字体
- **品牌文案回归**：页面标题与顶栏恢复「大乐透历史开奖数据分析」，不再使用「数据实验室」作为主标题
- **PWA 缓存升级**：`dlt-cache-v1.6.0`，确保老用户拿到新样式
- 测试 65 项全通过

### v1.5.1

- 修复 GitHub Actions 自动更新：新增新浪彩票增量源，绕开海外 IP 对体彩官网与中彩网的 WAF 拦截
- 更新并发组改为 `update-lottery-data-v2`，解决任务长期 queued
- `update.js` 支持 `--source`、`--browser`、`--force-browser`

### v1.4

- 回测新增「中奖率（≥七等奖）」、平均固定奖、显著性检验、近半 / 早半分段
- 模拟选号支持对照最新一期判定
- 遗漏分析新增超均回补榜

### v1.3

- 单文件拆分为 shared / core / charts / check / app
- 新增 6 个分析面板、深色主题、PWA、CSV 导出
- 修复综合加权评分退化、返奖率低估、XSS 等问题

---

## License

[MIT](./LICENSE)
