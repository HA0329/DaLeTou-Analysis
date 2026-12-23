# 🎱 大乐透 / 双色球历史开奖数据分析

把中国体育彩票「超级大乐透」和「双色球」的全部历史开奖，做成一个可以自己跑、自己更新、自己验证的**静态数据分析站**。

两个彩种各有独立页面、独立统计引擎、独立中奖判定，共用一套视觉与图表组件；两页顶栏都能一键切换。纯 HTML / CSS / JavaScript，无构建、无第三方运行时依赖，浏览器打开即用。

> ⚠️ **法律与娱乐提醒**：本项目仅用于历史开奖数据统计、技术学习与个人娱乐研究，**不构成任何投注建议、方案推荐、收益承诺或中奖预测**。彩票开奖为独立随机事件，历史频率、遗漏、共现与统计检验都不能预测未来结果；请理性参与、量力而行，未满 18 周岁不得购买彩票及兑奖，请勿追号、倍投或借贷购彩。

![双色球桌面端](screenshots/ssq-desktop.png)

---

## 一分钟了解

| 项目 | 大乐透 | 双色球 |
| --- | --- | --- |
| 页面 | `大乐透历史数据分析.html` | `双色球历史数据分析.html` |
| 选号 | 前区 35 选 5 + 后区 12 选 2 | 红球 33 选 6 + 蓝球 16 选 1 |
| 开奖 | 周一 / 三 / 六 21:25 | 周二 / 四 / 日 21:15 |
| 奖级 | 2026 新规 7 奖级，含追加与 8 亿升级档 | 6 常规奖级 + 特别规定福运奖（奖池≥15亿） |
| 数据 | `data.js`，2965 期；`ssq-data.js`，3544 期 |
| 数据源 | 页面在线：新浪 / 体彩官网 / 中彩网；Actions：新浪优先 | 页面在线：中国福彩官网（本地代理）/ 新浪彩票 JSONP；Actions：新浪彩票 |
| 自动更新 | `update-data.yml`，开奖后 21:45 / 23:00 | `update-ssq-data.yml`，开奖后 21:45 / 23:00 |
| 页面分区 | 24 个 | 23 个（没有「后区专项」） |

> 云端由 GitHub Actions 自动更新；本机长期运行用 `AUTO_UPDATE=1` 自动写盘；直接双击 HTML（`file://`）只做只读检查并提醒，不修改本地文件。

两个页面的统计范围、主题、折叠、搜索、分享图、数据诊所等交互一致；切过去是独立页面，不会把两个彩种的数据混在一起。

---

## 功能地图

| 能力 | 大乐透 | 双色球 |
| --- | --- | --- |
| 最新一期 | 号码、奖池、销量、完整公告、下期倒计时、过期提醒 | 同左；公告含一至六等奖及特别奖 |
| 中奖查询 | 支持复式 12+6、追加投注，2026 新规 7 奖级；未中奖时提示「差一点」最小补号方案 | 红球 6~20 个、蓝球 1~16 个，6 常规奖级 + 福运奖复式计算；未中奖同样提示「差一点」 |
| 玩法规则 | 9 奖级 → 7 奖级、奖池 ≥8 亿升级档；「期望账」把月投入 / 年数折算成期望净亏、包圆成本与头奖难度 | 同左，按双色球组合数 17,721,088 注折算 |
| 历史记录 | 搜索 / 翻页 / 展开公告 / 点期号回填 / 导出 CSV | 同左 |
| 号码走势 | 前区 / 后区走势网格，可显示遗漏，点击看详情 | 红球 / 蓝球走势网格，可显示遗漏 |
| 出现频率 | 前区 / 后区频率柱状图 + 冷热 TOP10 | 红球 / 蓝球频率柱状图 + 冷热 TOP10 |
| 遗漏分析 | 当前 / 平均 / 最大遗漏、标准差、回补压力、排序 | 同左，分红色球 / 蓝球 |
| 和值 | 前区和值走势、档位分布、实际 vs 理论 | 红球和值走势（21~183）、档位分布 |
| 跨度 | 跨度分布 / 走势、龙头凤尾排行 | 红球跨度分布 / 走势 |
| 结构 | 奇偶比、大小比、三区分布、常见形态 | 同左，大小线 17，三区 01–11 / 12–22 / 23–33 |
| 重号 · 邻号 · 同尾 | 每期个数分布 + 最近 20 期明细 | 同左，按 6 个红球计算 |
| 012 路 · AC · 尾数 | 除 3 余数、AC 离散度、尾数频次 | 同左，AC 基准为 `−5` |
| 后区专项 | 后区和值 / 跨度 / 频率 | —（双色球只有 1 个蓝球，不设此面板） |
| 号码矩阵 | 35×12 热度矩阵、滑动窗口 | 33×16 热度矩阵、滑动窗口 |
| 共现热力图 | 35×35 前区两两同现 | 33×33 红球两两同现 |
| 高频组合 | 前区两码 / 三码、后区两码 TOP15、连号 | 红球两码 / 三码 TOP15、连号 |
| 奖金与返奖率 | 平均 / 中位返奖率、一等奖走势、奖级累计 | 同左，按双色球奖级统计 |
| 选号玩法实验室 | 固定号 + 随机补号 → 一张复式/胆拖号码；可直接设 6+3、6+4 等规格并显示注数、金额；预算内自动缩减补号；单次最多 2000 注 | 同左，红球 / 蓝球同构（蓝球锁 1 个） |
| 下一期预测 | 7 种统计方法 + 可配置回测 + 随机基准 | 同左，7 种方法、常规 6 奖级回测（福运奖未计入） |
| 分享图 | 1080×1350 PNG，含推荐号码、评分、回测 | 同左，白底报告卡 |
| 随机性实验室 | 长期购彩蒙特卡洛（净收益分布直方图 / 回本概率）+ 500 期分段卡方数据体检 + 热号错觉对照，可一键切到剔除早期异常数据 | 同左（8 块体检全部正常，无异常区块） |
| 数据诊所 | 来源、期数、数据时间、本地质量校验、缺失值统计、源探测、历史均匀性摘要（可跳到数据体检） | 同左；Actions 状态 |

### 体验

- **统计范围一键切换**：全部历史 / 近 2000 / 1000 / 500 / 300 / 100 / 50 期；大乐透另有「2013-11-27 之后（剔除早期异常数据）」档，所有统计与图表即时重算
- **数据可核对**：页脚展示数据指纹（SHA-256 前 16 位）；频率面板在统计范围包含异常早期区块时给出提醒条，一键改用干净数据
- **深色 / 浅色主题**：跟随系统偏好，也可手动切换并记忆（快捷键 `T`）
- **手机端深度优化**：压缩顶栏 / 头图 / 卡片留白；历史记录卡片化；走势图与宽表固定首列并提示横向滑动；图表坐标轴标签自动避让；玩法实验室控件两列排布、号码按钮 36px；Toast 与悬浮按钮避开底部安全区
- **响应式 + 单行滚动导航**：手机端不撑高吸顶栏；430px 以下品牌只保留 logo，330px 以下概览卡片单列
- **面板可折叠**（状态记忆）、图表悬停数值、`/` 聚焦搜索、`Esc` 关闭弹层、`U` 在线更新
- **PWA 离线可用**：Service Worker 网络优先，断网时回退缓存；两个彩种各有独立 manifest
- **零依赖**：无 npm 运行时依赖、无构建步骤、无 CDN 外链

---

## 双色球版细节

- **规则**：红球 `01–33` 选 6，蓝球 `01–16` 选 1；单注 2 元；每周二、四、日 21:15 开奖，20:00 停售。
- **奖级**：`6+1` 一等奖、`6+0` 二等奖（浮动）；`5+1` 三等奖 3000 元；`5+0 / 4+1` 四等奖 200 元；`4+0 / 3+1` 五等奖 10 元；`2+1 / 1+1 / 0+1` 六等奖 5 元。2026 新规特别规定：奖池 ≥15 亿元时增设福运奖（`3+0`，单注 5 元），执行后直至某期开奖后奖池 <3 亿元停止。
- **复式**：红球最多 20 个、蓝球最多 16 个；中奖查询按展开后的注数逐注判定并汇总。
- **统计**：红球频率 / 遗漏 / 和值 / 跨度 / 三区 / 奇偶 / 大小 / 重号 / 邻号 / 同尾 / 012 路 / AC / 共现，蓝球频率与遗漏；和值范围 `21~183`，三区 `01–11 / 12–22 / 23–33`。
- **预测与回测**：综合加权、频次、近期热度、遗漏回补、转移跟随、冷热混合、和值区间 7 种方法；回测按双色球常规 6 奖级计算中奖率、平均奖金（福运奖未计入），并对照纯随机基准。
- **数据**：3537 期，`2003001 ~ 2026140`，最新 `2026140`（2026-12-06）；全部期次都有号码与日期，最近 500 期补奖池、销量与奖级公告。

---

## 数据更新

### 大乐透：四级降级

GitHub Actions 的 runner 在海外机房，体彩官网会返回 **HTTP 567 WAF 拦截页**，中彩网接口会被 **RST**，无头浏览器也可能超时。因此 `update.js` 按以下顺序降级：

| 层级 | 数据源 | 适用场景 |
| --- | --- | --- |
| 1 | 新浪彩票 `gameOpenList` + `gameOpenInfo`（`lottoType=201`） | Actions / 海外 IP 默认源；列表取期号，逐期详情补奖池、销量、奖级；只做增量 |
| 2 | 体彩官网 JSON | 国内网络 / 本地服务器，官方字段最全 |
| 3 | 中彩网公开 JSON（`transactionType=10001001&lotteryId=281`） | 官网被 WAF 拦截时；含奖池、销量、完整奖级 |
| 4 | 无头 Chromium 打开中彩网页面，在页面上下文 `fetch` 接口 | 以上都失败时的最后兜底 |

- 定时：每周一 / 三 / 六 **21:45** 与 **23:00**（北京时间）
- 手动：Actions → `Update Lottery Data` → `Run workflow`，可勾选 `force_full`、指定 `source`
- 并发组：`update-lottery-data-v2`，避免历史 queued run 占锁
- 命令：`node update.js --json --browser`
- 实测：2026-12-07 自动更新成功；数据 2958 期，最新 `26140`（2026-12-07）

### 双色球：页面在线 + Actions 兜底

双色球不再只读仓库里的 `ssq-data.js`：

- **页面「在线更新」**：本地服务器模式先走 `/ssq-api` 代理中国福彩官网，再用新浪彩票 JSONP 兜底；GitHub Pages 模式直接走支持跨域的新浪彩票 JSONP（福彩官网接口不返回 CORS 头）。在线源都不可用时，才退回同源 `ssq-data.js`。
- **顶部按钮**：与大乐透一致，为「在线更新 / 写入数据 / 内置数据」；「写入数据」只在本地服务器模式可用，写回同目录 `ssq-data.js`，Pages 纯静态模式会提示不可写。
- **Actions 自动更新**：仍使用新浪彩票公开接口（`lottoType=101`），列表接口直接返回红球 / 蓝球，全量历史约 36 个请求；最近 500 期再逐期取详情，补奖池、销量与奖级。
- 定时：每周二 / 四 / 日 **21:45** 与 **23:00**（北京时间）
- 手动：Actions → `Update SSQ Lottery Data` → `Run workflow`，可勾选 `force_full`
- 并发组：`update-ssq-data-v1`
- 命令：`node update-ssq.js --json`
- 写入策略：只有新增期次或补到缺失详情时才写 `ssq-data.js`；没有变化时只读取、不提交，也不会误报「已更新」

### 共用约定

- 抓取后统一做期号去重、按期号降序、号码范围与字段校验，再写入数据文件
- `DATA_META` / `SSQ_DATA_META` 记录 `source`、`sourceName`、`count`、`latest`、`latestDate`、`generatedAt`、`schemaVersion`、`ruleVersion` 与 `sourceInfo`；双色球额外记录 `detailFrom`
- 奖池 / 销量缺失时保留 `null`，不折成 0；返奖率只统计销量可解析且有公告的期次
- 页面「数据诊所」和页脚读取元信息，不再靠猜
- `GITHUB_TOKEN` 的 push 不会触发其他 workflow，这是 GitHub 的安全设计
- 因此数据 workflow 在推送 `data.js` / `ssq-data.js` 后，会用 `gh workflow run pages.yml --ref main` 显式触发 Pages 部署；`pages.yml` 每天北京时间 00:30 还有一次兜底部署
- 判断线上是否最新：看页面顶部「数据更新」角标，或直接比较 `latest.json` 与 `data.js` / `ssq-data.js` 的最新一期
- GitHub Pages 项目站点默认同一时间只有一个发布来源。当前 `feature/statistical-engine-v2.4` 仅通过 Settings → Pages 的“Deploy from a branch”临时预览，尚未合并 `main`；预览验收后需在同一页面把 Branch 切回 `main`、目录保留 `/ (root)` 并保存，再恢复主仓库线上来源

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
AUTO_UPDATE=0 node server.js  # 只预览，不自动写盘
```

直接双击 HTML 也能看数据和图表。双色球「在线更新」会先尝试新浪彩票 JSONP，在线源失败时再读取同目录 `ssq-data.js`；大乐透在 `file://` 下只读检查云端 `latest.json`。发现新数据后只写入浏览器缓存，**不会修改本地 data.js / ssq-data.js**。需要自动写回数据文件时，再使用本地服务器长期运行。

### 本机长期运行自动更新

`启动页面.bat` 默认设置 `AUTO_UPDATE=1`：本地服务器会在开奖日 **21:45 / 23:00** 自动运行 `update.js` / `update-ssq.js`，写回对应数据文件并生成 `latest.json`。更新前备份、带进程锁，日志写入 `logs/auto-update.log`。

```bash
AUTO_UPDATE=1 node server.js   # 手动开启
AUTO_UPDATE=0 node server.js   # 关闭，只提供页面和手动更新
```

`http://127.0.0.1:8123/health` 会返回 `autoUpdate.enabled` 和最近一次结果，便于确认本机定时器状态。

### 更新数据

```bash
node update.js                 # 大乐透增量（新浪 → 官网 → 中彩网）
node update.js --check         # 只检查，不写文件
node update.js --source=sina   # 指定新浪（CI 默认源，仅增量）
node update.js --source=zhcw   # 指定中彩网
node update.js --browser       # 允许无头浏览器兜底（CI 用）
node update.js --full          # 强制全量重建

node update-ssq.js             # 双色球增量（新浪）
node update-ssq.js --check     # 双色球只检查，不写文件
node update-ssq.js --full      # 双色球全量重建
```

对应 npm 脚本：

```bash
npm run update         # 大乐透增量
npm run check          # 大乐透只检查
npm run update:ssq     # 双色球增量
npm run check:ssq      # 双色球只检查
npm test               # node:test 用例
npm run lint           # 所有 JS 语法检查
```

### 测试覆盖

`npm test` 覆盖双彩种数据校验 / 合并去重 / 文件往返、统计引擎守恒关系、大乐透 13 个中奖条件、双色球 6 个常规奖级 + 福运奖、最新一期奖池上下文、复式注数守恒、回测可复现性、两个页面的 HTML/JS id 与锚点契约、PWA manifest 与数据诊所链接、双色球官网字段映射与增量合并、χ² 检验 p 值精度（gammln）、分段卡方体检 / 奖级概率分布 / 蒙特卡洛 / SHA-256 指纹 / 「差一点」补号枚举，以及在最小 DOM 桩里真实执行页面脚本的集成冒烟测试（含随机性实验室、早期提示条、剔除早期范围档、期望账、数据诊所联动）。

---

## 项目结构

```text
大乐透历史数据分析.html     大乐透页面（hero / 24 个面板 / 数据诊所 / 分享图）
双色球历史数据分析.html     双色球页面（23 个面板 / 一键切换）
index.html                  旧链接跳转页
css/styles.css              设计系统：亮暗主题、响应式、号码球、面板、弹窗

js/game-rules.js            单一规则源：双彩种号码范围、奖级奖金、开奖时间、和值/预测/分享图/数据文件参数
js/game-shared.js           通用工具与规则驱动接口：格式化、转义、校验、CSV、随机、开奖上下文、sha256Hex（数据指纹）
js/game-core.js             通用统计引擎：computeAll / 预测 / 回测 / 分段卡方体检（chunkAudit）/ 奖级概率分布（payoutDistribution）/ 蒙特卡洛（monteCarlo）
js/game-check.js            通用中奖查询（由规则决定奖级与固定奖）；nearestMiss 枚举「差一点」最小补号
js/game-share.js            通用 1080×1350 分享图渲染
js/game-app.js              通用页面引擎：面板渲染、统计范围、在线更新、数据诊所、弹窗与交互
js/feature-registry.js       受控插件注册中心：元信息、依赖拓扑、权限校验、版本兼容与事件总线
js/plugin-host.js            插件宿主内核：服务注入、权限网关、生命周期、渲染调度、异常隔离与运行时启停
js/builtin-plugins.js        内置插件入口：汇总 js/plugins/*.js 静态定义（兼容 v2.6 轻量清单入口）
js/plugins/*.js              9 个功能域插件：概览与最新开奖 / 频率分析 / 可视化 / 奖金工具 / 实验实验室 / 历史记录 / 玩法选号 / 中奖查询 / 随机性实验室

js/dlt-shared.js            大乐透薄包装（game-shared + 大乐透规则）
js/dlt-sources.js           大乐透数据源适配：新浪 / 官网 / 中彩网 / JSONP / 浏览器兜底
js/dlt-core.js              大乐透薄包装（game-core）
js/dlt-charts.js            轻量 Canvas 图表：柱状 / 折线 / 热力图，DPR 适配与 tooltip（两页共用）
js/dlt-check.js             大乐透薄包装（game-check，2026 新规 7 奖级）
js/dlt-share.js             大乐透薄包装（game-share）
js/dlt-app.js               大乐透页面配置：数据文件、接口地址、文案、后区专项面板
js/pick-lab-core.js         选号玩法实验室纯计算：固定号 + 随机补号、复式 / 胆拖 / 预算、抽样、去重
js/pick-lab.js              选号玩法实验室 UI：固定号 + 随机补号 → 一张复式/胆拖号码（两页共用）

js/ssq-shared.js            双色球薄包装（game-shared + 双色球规则，含福运奖）
js/ssq-sources.js           双色球在线数据源：福彩官网字段映射 / 新浪 JSONP / 增量合并
js/ssq-core.js              双色球薄包装（game-core）
js/ssq-check.js             双色球薄包装（game-check，6 常规奖级 + 福运奖）
js/ssq-share.js             双色球薄包装（game-share）
js/ssq-app.js               双色球页面配置：数据文件、接口地址、文案

data.js                     大乐透历史开奖数据（自动生成，格式 v3）
ssq-data.js                 双色球历史开奖数据（自动生成，SSQ_RAW_DATA + META）
latest.json                 双彩种轻量版本清单（本地 file:// 只读检查用）
update.js                   大乐透命令行更新入口（多源、增量、浏览器兜底）
update-ssq.js               双色球命令行更新入口（复用 ssq-sources 新浪适配器 / ssq-shared 校验与写文件）
server.js                   本地服务器：静态资源 + 体彩/福彩官网代理 + data.js/ssq-data.js 写回 + 可选定时更新
tools/write-latest.js       从 data.js / ssq-data.js 生成 latest.json
tools/zhcw-browser-fetch.js Playwright 抓取器（仅 CI / 本地兜底安装）
sw.js                       双彩种 Service Worker（网络优先）
manifest.webmanifest        大乐透 PWA manifest
manifest-ssq.webmanifest    双色球 PWA manifest
test/                       node:test 测试套件
screenshots/                界面截图
.github/workflows/          update-data.yml / update-ssq-data.yml / pages.yml
```

### 数据格式（示例，实际期号与金额以数据文件为准）

大乐透：

```js
var RAW_DATA = [
  ["26140", "2026-12-07", [2,4,12,18,27], [5,12], 725658374.6, 301145555,
    [["一等奖", 2, 10000000], ...]],
  // ...
];
var DATA_META = {
  version: 3,
  source: "sina",
  sourceName: "新浪彩票开奖数据",
  count: 2958,
  latest: "26140",
  latestDate: "2026-12-07",
  generatedAt: "2026-12-07T14:37:51.080Z"
};
```

双色球：

```js
var SSQ_RAW_DATA = [
  ["2026140", "2026-12-06", [1,6,7,10,12,18], [2], 1202681238, 433581256,
    [["一等奖", 7, 8279442], ["二等奖", 162, 177130], ...]],
  // ...
];
var SSQ_DATA_META = {
  version: 1,
  source: "sina",
  sourceName: "新浪彩票",
  count: 3537,
  latest: "2026140",
  latestDate: "2026-12-06",
  detailFrom: "2023094",
  generatedAt: "2026-12-07T14:37:51.080Z"
};
```

- 奖池为当期开奖后滚存金额，下一期开奖前奖池即上一期的该值
- 大乐透早期期次官网未公布奖池 / 销量 / 公告明细，对应字段为空数组或 0，统计时已剔除
- 双色球最近 500 期才有完整奖池 / 销量 / 奖级，`detailFrom` 标记详情起始期号
- 不要手动编辑数据文件；更新脚本写入前会备份，写出后会重读自校验

---

## 页面架构

### 脚本加载顺序

```text
大乐透：data.js → game-rules → game-shared → dlt-shared → dlt-sources → game-core → dlt-core
        → dlt-charts → feature-registry → plugin-host → builtin-plugins → plugins/overview-workbench
        → plugins/frequency-analysis → plugins/visualization-core → plugins/prize-tools
        → plugins/experiment-lab → plugins/history-records → plugins/pick-lab-tool
        → plugins/number-check → plugins/randomness-lab → pick-lab-core → pick-lab
        → game-check → dlt-check → game-share → dlt-share → game-app → dlt-app

双色球：ssq-data.js → game-rules → game-shared → ssq-shared → ssq-sources → game-core → ssq-core
        → dlt-charts → feature-registry → plugin-host → builtin-plugins → plugins/overview-workbench
        → plugins/frequency-analysis → plugins/visualization-core → plugins/prize-tools
        → plugins/experiment-lab → plugins/history-records → plugins/pick-lab-tool
        → plugins/number-check → plugins/randomness-lab → pick-lab-core → pick-lab
        → game-check → ssq-check → game-share → ssq-share → game-app → ssq-app
```

`test/dom-contract.test.js` 与 `test/ssq-dom.test.js` 会锁定顺序与依赖关系。

### 新增面板

1. HTML 加 `<section class="panel" id="xxx" data-sec="xxx">` 与导航 `<a href="#xxx" data-sec="xxx">`
2. 在 `js/game-app.js` 的 `renderAll()` 里加 `buildXxx()`（双彩种共用；仅某一彩种才有的面板用配置开关/元素是否存在来守卫）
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

大乐透在 `js/dlt-sources.js` 里实现 `{ id, name, fetchPage(page, opts) }` 并加入 `SOURCE_ORDER`；返回统一的 `{ total, list }`，映射成 `[期号, 日期, 前区, 后区, 奖池, 销量, 公告]` 后交给 `Shared.assertRows` 校验。双色球页面在线源在 `js/ssq-sources.js`，含福彩官网字段映射、新浪彩票 JSONP 与增量合并；命令行 `update-ssq.js` 复用同一适配器与 `SsqShared.assertRows` / `dataFileContent`，不再另写一份抓取与校验。

---

## 界面

| 双色球桌面端 | 双色球移动端 |
| --- | --- |
| ![双色球桌面端](screenshots/ssq-desktop.png) | ![双色球移动端](screenshots/ssq-mobile.png) |

| 大乐透亮色 | 大乐透暗色 |
| --- | --- |
| ![大乐透亮色](screenshots/desktop-light.png) | ![大乐透暗色](screenshots/desktop-dark.png) |

更多分区截图见 `screenshots/`。

---

## 常见问题

**Q：顶栏「大乐透 / 双色球」是同一个页面内切换吗？**
A：不是。两个彩种规则、奖级、统计口径差异很大，所以各自是独立页面；切换只跳转页面，不刷新成同一个 URL，避免两套引擎互相污染。

**Q：页面上的「在线更新」和 GitHub Actions 是什么关系？**
A：页面「在线更新」优先向公开开奖接口实时请求（大乐透：体彩官网 → 中彩网；双色球：本地服务器走福彩官网代理 → 新浪彩票 JSONP，Pages 走新浪 JSONP），在线源不可用时才读取同源 `data.js` / `ssq-data.js`。Actions 更新的是仓库里的数据文件，作为所有访客的兜底数据；两者不是同一个更新通道。

**Q：双色球为什么页面在线源不直接请求福彩官网？**
A：福彩官网接口不返回 CORS 头，GitHub Pages 的浏览器脚本无法直读；因此 Pages 使用支持 JSONP 的新浪彩票公开接口。通过本地服务器打开时，页面会走 `/ssq-api` 代理福彩官网，优先使用官方数据；新浪作为自动降级源。

**Q：双色球为什么没有「后区专项」？**
A：双色球只有 1 个蓝球，后区和值 / 跨度 / 两码组合没有统计意义；蓝球频率、遗漏、大小、奇偶已经放在频率和遗漏面板里。

**Q：为什么分享图里的回测数据是「—」？**
A：先在「下一期预测」面板点一次「历史回测」，再生成分享图；回测结果只存在于当前页面会话，不会上传。

**Q：数据源之间字段不一致怎么办？**
A：新增期次优先使用新浪（逐期详情与官网一致）；大乐透在新浪不可用时才切官网 / 中彩网。老期次的奖池 / 销量 / 奖级存在少量差异，因此只对新增期使用，不轻易全量覆盖历史。所有写入前都会经过 `assertRows` 校验。

**Q：更新后页面还是旧数据？**
A：Service Worker 是网络优先，正常刷新会拿新文件；如果 CDN / 浏览器仍命中旧缓存，可在开发者工具里注销 Service Worker，或等待 `sw.js` 的版本号更新后自动清缓存。

---

## 版本

### v3.2.0（main，「开奖簿」启发改造）

- 新增「随机性实验室」面板（内置插件 `randomness-lab`）：长期购彩蒙特卡洛（连买 1~40 年，总投入 / 固定奖返奖率 / 中位净收益 / 回本概率 / 净收益分布直方图）+ 500 期一段的卡方数据体检（大乐透检出 07001–10100、10101–13139 两个显著异常区块，双色球全部正常）+ 热号错觉对照
- 统计范围新增大乐透专属档「2013-11-27 之后（剔除早期异常数据）」；频率面板在包含异常区块时显示早期数据提醒条，一键切换；数据诊所新增历史均匀性摘要与跳转数据体检
- 中奖查询未中奖时显示「差一点」（nearestMiss 枚举最小补号与对应奖级）；规则页新增「期望账」（月投入 × 年数的期望净亏、包圆全组合成本、头奖难度类比）；页脚新增数据指纹（SHA-256 前 16 位）
- 修复 game-core 中 gammln 实现错误（此前所有 χ² 检验 p 值失真）
- 全量 192 项单元测试 + 106 项浏览器端到端检查通过；统一版本号 3.2.0 / 缓存 `dlt-cache-v3.2.0`

### v3.1.2（特性分支 `feature/feature-registry-v2.6`，删除首页研究工作台）

- 移除大乐透 / 双色球页面顶部的「研究工作台」区块（标题说明、四张摘要小卡、三个主题分组导航），主内容直接从「概览」卡片开始
- 清理工作台对应的 JS 渲染代码与 CSS 样式；overview-workbench 插件显示名改为「概览与最新开奖」（id 不变）
- 契约测试与冒烟测试同步更新；统一版本号 3.1.2 / 缓存 `dlt-cache-v3.1.2`

### v3.1.1（特性分支 `feature/feature-registry-v2.6`，插件中心移入主导航）

- 插件中心改为独立面板 `section#plugins`，位于「历史开奖记录」与「赞赏支持」之间；主导航新增「插件中心」入口（记录 → 插件中心 → 支持）
- 支持与其他面板一致的折叠交互与滚动高亮（滚动到插件中心时导航自动高亮并居中）
- 研究工作台「实验与工具」分组增加「插件中心」快捷入口
- 新增两条 DOM 契约测试；统一版本号 3.1.1 / 缓存 `dlt-cache-v3.1.1`

### v3.1.0（特性分支 `feature/feature-registry-v2.6`，平台级插件中心交互改版）

- 修复插件开关被「回到顶部」浮动按钮遮挡导致手机端点不到「启用」的问题；修复「全部启用」按钮样式变量未定义的问题
- 插件中心重做：搜索框 + 状态筛选（全部 / 运行中 / 已停用 / 异常，带计数）+ 空状态清除；卡片改为图标 / 状态徽章 / 权限依赖标签 / 渲染统计，右上角无障碍开关（role="switch"）
- 启用插件时自动按依赖链启用前置依赖；停用被依赖插件仍拦截并说明原因；修复停用→启用重复 bind 事件的问题
- 手机端搜索框防缩放、筛选 chip 等宽、触控热区扩大；暗色主题适配；新增搜索 / 筛选 / 自动依赖启用测试
- 统一版本号 3.1.0 / 缓存 `dlt-cache-v3.1.0`

### v3.0.0（特性分支 `feature/feature-registry-v2.6`，阶段 6 深度插件化）

- 新增插件宿主 `PluginHost`：声明式服务注入、权限网关、setup / bind / render 生命周期、依赖拓扑调度、单插件异常隔离与缓存占位
- 页面初始化、渲染调度与插件面板事件绑定收口到宿主；8 个功能域拆为独立静态插件（`js/plugins/*.js`），策略实验实验室与玩法选号工具声明依赖频率分析插件
- 工作台「插件中心」可交互：查看状态 / 版本 / 权限 / 依赖 / 最近渲染耗时 / 累计次数 / 异常统计，支持单插件停用与启用、被依赖插件停用拦截、一键全部启用，偏好按彩种保存在本地
- 宿主不可用时回退传统渲染；仍为纯静态、零第三方运行时依赖、不执行任意第三方在线脚本
- 统一版本号 3.0.0 / 缓存 `dlt-cache-v3.0.0`

### v2.6.0（特性分支 `feature/feature-registry-v2.6`，阶段 5 插件系统）

- 受控轻量插件注册中心：插件元信息、依赖拓扑、权限声明、安装 / 激活 / 停用 / 卸载生命周期与错误隔离
- 内置插件先完成清单迁移：历史记录、频率分析、图表引擎、策略实验实验室、选号工具；工作台可查看插件状态、权限与依赖
- 本轮不接入任意第三方在线 JavaScript；插件只能通过注册中心 API 与已声明权限访问受控能力
- 统一版本号 2.6.0 / 缓存 `dlt-cache-v2.6.0`

### v2.5.0（特性分支 `feature/experiment-lab-v2.5`，已推送远端做 Pages 预览，未合并 `main`）

- 策略实验实验室：训练 / 保留段拆分、多种子重复实验、Wilson 区间、风险差值、Cohen h、Bonferroni 校正 p 与两段稳定性判断
- 报告区分训练段与保留段；保留集仅作样本外检查，提示不要围绕同一保留集反复挑策略
- 策略标注角色与消融分组；所有结论仍限定为历史样本对照，不构成投注建议、方案推荐或中奖预测
- 统一版本号 2.5.0 / 缓存 `dlt-cache-v2.5.0`

### v2.4.0（特性分支 `feature/statistical-engine-v2.4`，已推送远端做 Pages 预览，未合并 `main`）

- 统计严谨层：频率面板按理论随机抽取概率做卡方均匀性检验，号码榜与共现榜补充 Wilson 95% 置信区间和 Bonferroni 校正 p 值
- 显著性结果仅描述历史样本偏离，不代表号码下期更容易出现，也不构成中奖承诺
- 页脚展示可见版本号与项目仓库地址；工作台与页脚补充纯娱乐、不构成投注建议、未满 18 周岁不得购彩等合规提醒
- 统一版本号 2.4.0 / 缓存 `dlt-cache-v2.4.0`
- 回退预览：Settings → Pages → Branch 切回 `main`、目录 `/ (root)` 后保存；确认无需保留分支时再删除远端分支

### v2.3.0（本地特性分支，未推送主仓库）

- 首页新增研究工作台：汇总最新一期、开奖号码、统计范围、数据来源与更新时间，并按数据记录、统计研究、实验工具分组进入各面板
- 原有面板不下线，顶部主导航保持既有契约；窄屏工作台自适应压缩为单列 / 双列网格
- 统一版本号 2.3.0 / 缓存 `dlt-cache-v2.3.0`

### v2.2.0（本地特性分支，未推送主仓库）

- 数据治理：奖池 / 销量缺失保留 `null`，不再折成 0；数据诊所展示结构、号码、连续性、奖级公告与缺失值统计
- 元信息补充 `schemaVersion`、`ruleVersion`、`sourceInfo`；返奖率排除缺失销量与无公告期次
- 统一版本号 2.2.0 / 缓存 `dlt-cache-v2.2.0`

### v2.1.1

- 手机端深度优化：修复高 DPR 图表高度膨胀；压缩顶栏 / 头图 / 卡片 / 面板留白；历史记录改卡片流并修复展开公告内嵌表格；走势图固定期号首列并增加横向滑动提示；图表 X 轴标签按实际文字宽度自动跳格；玩法实验室控件两列布局；Toast / 回顶按钮避开底部安全区
- 统一版本号 2.1.1 / 缓存 `dlt-cache-v2.1.1`

### v2.1.0

- 双彩种实现合并：新增单一规则源 `js/game-rules.js` + 通用 `game-shared / game-core / game-check / game-share / game-app`，`dlt-*` / `ssq-*` 变为薄包装或页面配置；`update-ssq.js` 复用共享校验与新浪适配器
- 选号实验室改为骨架一次构建 + 局部更新，页签与弹窗补齐键盘操作和焦点管理，超 40 注的对照结果默认折叠
- 动态字段统一转义、硬编码号码参数改由规则推导、内联样式迁移为工具类；新增双色球冒烟测试与版本一致性测试
- 统一版本号 2.1.0 / 缓存 `dlt-cache-v2.1.0`，新增 `npm run stamp` / `npm run verify:version`

### v1.7.6

- 修复数据更新后 GitHub Pages 不部署的问题：`update-data.yml` / `update-ssq-data.yml` 推送数据后显式触发 `pages.yml`，不再依赖会被 `GITHUB_TOKEN` 静默忽略的 push 事件
- `pages.yml` 增加每天北京时间 00:30 的兜底部署；即使某次显式触发失败，线上最多延迟一天也会追上最新数据
- Pages 部署动作升级 `deploy-pages@v5`，修复 GitHub 强制 Node 24 后偶发 `No artifacts named github-pages` 的部署失败
- 修正 README 中「本项目不需要链式触发」的过时说明
- Service Worker 缓存升级 `dlt-cache-v1.7.6`

### v1.7.5

- 新增 `DltShared.buildLatestContext()` / `SsqShared.buildLatestContext()`：最新一期的奖池时点、下一期期号、福运奖状态集中计算，hero、概览、奖池走势、开奖公告、中奖查询共用同一份上下文
- 页面顶部数据角标显示「数据更新 MM-DD HH:mm」，数据文件生成时间或本次拉取时间变化时自动更新
- 新增最新一期上下文单元测试：8.04/7.20 时点、下一期期号、福运奖 15 亿/3 亿边界；全量 100 项通过
- Service Worker 缓存升级 `dlt-cache-v1.7.5`

### v1.7.4

- 大乐透文案区分「本期开奖前奖池 / 本期开奖后滚存 / 下一期开奖前奖池」：`8.04 亿` 是第 26138 期开奖前奖池，`7.20 亿` 是该期开奖后滚存、即第 26139 期开奖前奖池，避免被误读为同一时点
- 数据来源说明改为「官方公告口径 + 日常同步来源」，与实际 `DATA_META.source = sina` 一致
- 双色球补齐 2026 特别规定「福运奖」：奖池 ≥15 亿元时 `3+0` 单注 5 元，执行至某期开奖后奖池 <3 亿元停止；中奖查询、选号对照、规则表按当期开奖公告判断是否启用
- 双色球文案改为「6 个常规奖级 + 特别规定福运奖」；回测注明福运奖未计入
- 新增福运奖中奖判定测试；全量 97 项通过
- Service Worker 缓存升级 `dlt-cache-v1.7.4`

### v1.7.3

- `file://` 本地文件新增只读检查：读取云端 `latest.json`，有新一期时提示，点击后只更新浏览器缓存
- 新增 `latest.json` 轻量清单，GitHub Actions 更新数据时自动生成并提交
- 本地服务器支持 `AUTO_UPDATE=1`：开奖日 21:45 / 23:00 自动跑更新脚本并写回数据文件
- `启动页面.bat` 默认开启本机自动更新，`AUTO_UPDATE=0` 可只预览
- Service Worker 缓存升级 `dlt-cache-v1.7.3`

### v1.7.2

- 修复「发现新数据」提示里的「立即更新」点击无反应：提示条容器禁用了指针事件，按钮现在可正常点击
- 自动检查到的新数据会先缓存，点击后直接应用，不再二次请求；按钮同步显示「处理中…」
- 大乐透 / 双色球两页同步修复，Service Worker 缓存升级 `dlt-cache-v1.7.2`
- 新增提示条按钮可点击、自动检查结果直接应用的契约测试

### v1.7.1

- 双色球独立 PWA manifest，安装到桌面后从双色球页启动
- 数据诊所修正：自动同步时间改为 21:45 起（23:00 兜底），更新记录指向 `update-ssq-data.yml`
- Service Worker 按页面回退缓存，双色球离线时不再回退到大乐透页
- 双色球数据元信息补 `detailFrom`，页面与 README 说明最近 500 期详情范围
- 统一企业简约风残留：去掉衬线字体与米色文本，清理旧金色描边
- 重写 README 为双彩种说明，新增双色球截图、数据格式、脚本顺序与常见问题
- 测试新增 PWA / 数据诊所链接 / 数据元信息契约

### v1.7.0

- 新增双色球页面、独立统计引擎、中奖查询、预测 / 回测、分享图
- 两页顶栏加入「大乐透 / 双色球」一键切换
- 双色球数据 3536 期，覆盖 `2003001 ~ 2026139`
- 新增 `update-ssq-data.yml`，开奖后自动同步 `ssq-data.js`
- 移动端 430px 以下隐藏品牌文字，修复顶栏横向溢出
- 测试 80 项全通过

### v1.6

- 视觉回归企业简约风：白底、浅灰分区、红色通栏页头、红蓝强调色
- 分享图重绘为白底报告卡 + 深蓝品牌头
- PWA 缓存升级 `dlt-cache-v1.6.0`

### v1.5.1

- 修复 GitHub Actions 自动更新：新增新浪彩票增量源，绕开海外 IP 对体彩官网与中彩网的 WAF 拦截
- 更新并发组改为 `update-lottery-data-v2`

### v1.4

- 回测新增「中奖率」、平均固定奖、显著性检验、近半 / 早半分段
- 模拟选号支持对照最新一期判定
- 遗漏分析新增超均回补榜

---

## 变更记录

版本历史见 [CHANGELOG.md](./CHANGELOG.md)。

## License

[MIT](./LICENSE)
