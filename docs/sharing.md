# SM Board 工程分享

分享只发送当前画布。通过顶部 **Share → Create link** 生成链接，默认有效期 30 天，可选 1、7、30、90 天。复制链接后，收件人可直接查看、搜索和检查三张表。显示设置只在本次查看期间生效。

- **Update shared project** 用当前内容替换已发布快照，链接和到期时间保持不变。本地编辑、自动保存、撤销及切换版本都不会上传。
- **Renew** 从操作时刻算起设置所选天数，已有期限更长时不缩短。**Revoke link** 立即停止后续读取。已经打开的页面可能保有旧内容，刷新时重新校验。到期时打开的查看器也会清空画布。已被复制的数据无法远程收回。
- **Edit a copy** 保留原始快照的内部引用、布局、富文本和显示选项，分配独立 ID、草稿槽与版本记录。通过工程菜单 **Local copies** 切换，**Main workspace** 返回原草稿。浏览器空间不足时留在查看页，原草稿不变。切换设备或清理浏览器前，请保存 JSON 或备份历史。
- 每个本地工程在当前浏览器中管理一个链接。管理密钥单独保存在创建者的浏览器中。清除站点数据或更换设备可能永久失去管理权限。链接包含所有信号和备注，发给别人前请检查隐藏内容。

[格式与安全限制](sharing-limits.md) · [配额、维护与告警](sharing-ops.md) · [测试与结果](sharing-tests.md)

## 本地运行

使用 Node.js 24，在仓库根目录执行下列命令。已安装系统 Chromium 时可省略浏览器安装。

```sh
npm ci --ignore-scripts
npx playwright install chromium
npm run dev:share
```

访问 http://127.0.0.1:8787/ 。可通过 `PORT` 改端口。服务只监听回环地址，Miniflare 运行编译后的 Worker，使用临时 KV、R2 和 SQLite。测试服务在本地为 Turnstile 提供替身，拦截 Worker 的外发请求。关闭进程后临时云端数据消失，浏览器草稿仍保留。不要把这个服务暴露到公网。普通 `npm run dev`、静态托管及离线 HTML 没有分享后端。

## 服务与接口

[入口](../cloudflare/entry.mjs) 与 [Cloudflare 配置](../cloudflare.config.ts) 共用原站 Worker。生产仅允许 [站点配置](../cloudflare/site.mjs) 中的 HTTPS 主机。API 不接受跨站 Origin、压缩请求体或 URL 管理参数。查看页与接口均使用 noindex、no-store、no-referrer。禁止为这些路由启用强制缓存或记录请求体、授权头、完整链接。

| 方法和路径 | 作用 |
| --- | --- |
| `GET /api/shares/config` | 打开分享弹窗后读取公开设置 |
| `POST /api/shares` | 提交当前 JSON 和 `X-Turnstile-Token`、`X-Share-Days`，成功时一次性返回管理密钥 |
| `GET /s/{id}` | 单页查看器入口，支持直接访问和刷新 |
| `GET /api/shares/{id}` | 匿名读取当前有效的 Gzip 快照，`X-Share-Expires` 为毫秒时间戳 |
| `GET /api/shares/{id}/status` | 创建者读取修订号及时间 |
| `PUT /api/shares/{id}` | 创建者更新 JSON |
| `PATCH /api/shares/{id}` | 创建者通过 `X-Share-Days` 续期 |
| `DELETE /api/shares/{id}` | 创建者撤销 |
| `GET /api/shares/metrics` | 管理员读取汇总用量和告警 |

分享 ID 使用 128 位安全随机数，编码成 22 字符。独立的 256 位管理密钥通过 `Authorization: Bearer <token>` 提交。服务器仅持有绑定 ID 的 SHA-256 摘要。管理写入同时要求带双引号的 `If-Match` 修订号。发生 409 时重新打开 Share，确认修订后再操作。仅原浏览器持有凭证，无账号找回渠道。管理员凭证仅用于汇总监控。

## 部署准备

**取得部署及费用确认后，才可创建生产资源、部署 Worker 或推送 main。** 检查原站的生产版本、路由、KV、密钥和 Cron。保留回滚版本以及原有发布渠道。静态发布与 Worker 发布相互独立，GitHub Actions 继续通过已签名的发布接口更新前端。

1. 使用已有 Cloudflare 账号与授权。确认 R2 Standard 的开通状态和剩余额度。为本应用单独创建私有桶 `sm-board-shares`。若已存在先核对归属。无公开域名、无 r2.dev 访问，不向客户端发放存储访问密钥。创建命令为 `npx cf r2 buckets create --name sm-board-shares --storage-class Standard`。不需要 D1。
2. 在 Turnstile 管理台创建 **Managed** 小组件，仅允许 `sm-board.xaviergu-cn.workers.dev`，使用默认的非预授权模式。公开 Site Key 作为构建配置，Secret Key 存为 Worker Secret。只有创建时加载小组件。服务端 Siteverify 核对成功标志、hostname、`create_share` action 和 5 分钟有效期。验证中断时不写入 R2。
3. 在仓库之外准备仅部署者可读的 JSON 密钥文件。必填 `TURNSTILE_SECRET_KEY`、`SHARE_ADMIN_TOKEN`，后者可用 `openssl rand -hex 32` 生成。启用整站 CPU 监控时增加 `SHARE_ANALYTICS_TOKEN`，仅授予目标账号 Analytics Read 权限。密钥不使用 VITE_ 前缀，不放入工程、仓库、构建日志或命令行参数。密钥更新时保留原有设置。
4. 从原 Worker 找到现有 `RELEASES` 的 KV namespace ID。下面示例中各占位符应换成对应公开配置。建议首次保持分享关闭，验证无误再开启。

```sh
export RELEASES_KV_ID='<原站的32位KV命名空间ID>'
export TURNSTILE_SITE_KEY='<公开站点密钥>'
export SHARE_ACCOUNT_ID='<已配置分析密钥的账号ID>'
export SHARING_ENABLED=false
npm run test:share
npm run build:worker
```

若未配置分析密钥，请省略 `SHARE_ACCOUNT_ID`。构建只写本地文件。检查 `.cloudflare/output/v1/workers/default/worker.config.json` 与目标环境一致。此配置保留 `workers.dev` 主站，关闭版本预览、调用日志和追踪，静态资源经 Worker 优先处理。自建站点需一起调整站点地址、发布身份、主机名和 Turnstile 域名。不同环境使用独立桶和协调器。

5. 仅在确认后部署。使用已构建的 Build Output，显式关闭自动资源创建，避免误建同名 KV 或桶。

```sh
npx cf deploy --prebuilt --no-provision --secrets-file /secure/path/sm-board-secrets.json
```

首次部署声明 SQLite 类 `ShareCoordinator`。Worker 通过 `ctx.exports.ShareCoordinator` 获取实例。首次访问自动执行 [建表与索引](../cloudflare/shareStore.mjs) 及 [计数表初始化](../cloudflare/quotas.mjs)，无需手工 SQL。核实 Cron 为 `*/10 * * * *`，保留原有其他计划任务。确认首页、版本号和源代码下载正常。发布经审核的前端到 GitHub main，等原工作流完成后开启 `SHARING_ENABLED=true`。使用无敏感信息的小工程核验真实验证、匿名访问和撤销。不要在线上做压测。

6. 后续可以在 Worker 设置中调整变量，或在重新构建时通过同名环境变量传入。保留配置的受控副本，以免下次构建恢复默认值。回滚时先关闭创建和更新，保留原有存储和协调器类。切勿删除 SQLite 命名空间、重新绑定空桶或将桶开放给公众。

| 设置 | 缺省值 | 说明 |
| --- | --- | --- |
| `SHARING_ENABLED` | false | 全部分享读写的总开关，仍允许维护和受保护的监控 |
| `SHARE_CREATE_ENABLED` | true | 新建链接 |
| `SHARE_UPDATE_ENABLED` | true | 更新与续期，关闭后仍可撤销 |
| `SHARE_VIEW_ENABLED` | true | 匿名读取 |
| `MAX_PROJECT_SIZE` | 1048576 | 压缩前 JSON 字节上限，客户端读取同一配置 |
| `DEFAULT_EXPIRATION_DAYS` | 30 | 允许 1、7、30、90 |
| `SHARE_BUCKET_NAME` | sm-board-shares | 构建时指定私有桶名称 |
| `SHARE_WORKER_NAME` | sm-board | Analytics 查询使用的脚本名 |

其余限流和预算设置见 [运维说明](sharing-ops.md)。可配置自动 HTTPS 告警，或由现有管理监控定期轮询指标中的 `usage.alerts`。不在客户端保存管理员密钥。

## 只使用 R2 免费额度的运行策略

本站按最近 32 个 UTC 日统计 R2 请求，在 A 类 76 万次或 B 类 760 万次时自动暂停常规分享服务。公开分享的上限为 7 GB（含临时对象），[私人云端工程库](private-projects.md)另有 2 GB，两者共用请求额度。撤销与清理保留。此策略仅限制 SM Board 的操作，账号级免费额度还受其他服务影响。具体的停止和恢复条件见 [运维说明](sharing-ops.md)。

## 成本估算与维护

按 2026-12-22 查阅的官方公开价格估算，美元计价。免费用量与账号下其他项目共享，实际费用以 Cloudflare 账单为准。

| 服务 | 免费额度或限制 | 可能的增量费用 |
| --- | --- | --- |
| [R2 Standard](https://developers.cloudflare.com/r2/pricing/) | 每月 10 GB·月、100 万次 A 类、1000 万次 B 类，互联网出站免费 | 超额 A 类每百万次 $4.50，B 类 $0.36，按计费单位向上取整。存储每 GB·月 $0.015，2027-01-01 起新订阅和 2027-03-15 起旧订阅调整至 $0.0185 |
| [Workers](https://developers.cloudflare.com/workers/platform/pricing/) | 免费计划每天 10 万次请求，每次 10 ms CPU | 可选付费计划最低 $5/月，含每月 1000 万次请求与 3000 万 CPU-ms，超额每百万请求 $0.30、每百万 CPU-ms $0.02 |
| [SQLite Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/) | 每日 10 万次请求、13000 GB·s、读 500 万行、写 10 万行，账号存储 5 GB | 付费包含每月 100 万次请求、40 万 GB·s，超额每百万次 $0.15、每百万 GB·s $12.50，存储和 SQL 行数另有计价 |
| [Turnstile](https://developers.cloudflare.com/turnstile/plans/) | 免费版每账号 20 个组件，验证次数不限 | 本方案使用 Managed，无需购买 Enterprise |

假设每天 100 次新建、100 次更新和 2000 次匿名打开，链接保留 30 天，平均压缩后 10 KB，稳定期约占 30 MB。每月约 6000 次 R2 写入，另有对账列举。按每次打开都未命中缓存估算约 6 万次读取。打开一次通常有页面和数据两次 Worker 请求，另有配置、管理和原站 KV 用量。若账号有足够余量且 CPU 未超限，预计新增费用约 **$0/月**。R2 开通可能要求付款方式，超额可计费。应用开关与告警无法保证账单为零。应设置账户预算通知，检查付费套餐、KV、Workers、R2 和 Durable Objects 的合计用量。

大型富文本工程即使满足 1 MiB 也可能超过免费版 CPU 限制。上线前核对 [单次限额](https://developers.cloudflare.com/workers/platform/limits/) 和真实 CPU 分位数。容量、流量或错误持续增长时先暂停新增、调查异常，再考虑调整限制或扩容。多人高频访问应评估单协调器吞吐和共享网络下的 IP 限流。定期核对过期队列、告警与实际费用。
