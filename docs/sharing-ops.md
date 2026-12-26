# 分享服务运维

## 数据与一致性

同一私有 R2 Standard 桶只绑定一个 SQLite Durable Object 协调器。保持 `SHARE_BUCKET`、`ShareCoordinator` 和实例名 `sharing-v1` 的对应关系。生产和测试要使用不同的桶及命名空间。禁止给桶绑定公开域名或启用 r2.dev。不要用按对象年龄删除的规则处理有效快照，续期只改元数据。

- Worker 校验当前工程并压缩。协调器先在 SQLite 预留 Gzip 字节，再用随机对象键写入 R2。写入完成后，用同步事务复查管理摘要、修订号和有效期，切换当前快照指针。并发更新只有一个能提交，其他请求收到 `409` 后应重新打开分享窗口。
- 读取先查权限和到期时间。协调器最多在内存中缓存 8 MiB 的压缩数据，最长 5 分钟。缓存按不可变对象键区分，访问始终复查当前指针。等待 R2 期间若发生撤销、更新或过期，旧数据不再返回。已经下载到对方设备的内容无法收回。
- 撤销立即移除访问记录。定时任务建议每 10 分钟运行，每次处理最多 250 条过期记录及 500 个待删除对象。未提交的预留在 15 分钟后可回收。只有 R2 确认删除后才释放额度，重试不会重复扣减。维护任务独立于分享开关运行。
- 完成一轮对账后隔 24 小时重启扫描。每次定时任务最多列出 1,000 个对象，游标写入 SQLite。扫描修正已知对象的计费大小，将失去记录的快照排入删除队列，并统计其他文件的占用。若扫描期间有写入，`usage.lastScan.changed` 会标记这次比较可能受并发影响。无并发时仍出现 `drift` 应检查对象是否被外部删除、任务是否积压。

## 服务端参数

除密钥和名称外，下面的数值均为正整数，可通过 Worker 配置调整。限制只作用于分享功能。每个 IP 的滑动窗口用 Cloudflare 客户端地址的摘要索引，超过速率返回 `429` 和 `Retry-After`（秒）。管理操作先验权，再计入对应链接的更新次数。

| 变量 | 默认值 | 含义 |
| --- | ---: | --- |
| `CREATE_PER_IP_HOUR` | 20 | 同一 IP 每小时创建请求数，含验证失败的尝试 |
| `UPDATE_PER_SHARE_MINUTE` | 10 | 同一项目每分钟更新和续期的合计请求数 |
| `VIEW_PER_IP_MINUTE` | 120 | 同一 IP 每分钟读取快照、配置与管理状态的合计请求数 |
| `INVALID_PER_IP_MINUTE` | 30 | 同一 IP 每分钟的非法输入及鉴权失败限制 |
| `MAX_SHARE_REQUESTS_PER_HOUR` | 10,000 | 每个 UTC 整点小时的分享 API 请求上限 |
| `MAX_NEW_SHARES_PER_DAY` | 3,000 | 每个 UTC 日成功创建的上限 |
| `WARN_STORAGE_BYTES` | 6,000,000,000 | 到达后告警 |
| `MAX_STORAGE_BYTES` | 7,000,000,000 | 禁止新增和使总量超过上限的增长型更新 |
| `EMERGENCY_STORAGE_BYTES` | 7,000,000,000 | 禁止写入新快照，更新期间新旧对象并存也不得超过此值 |

容量限制返回 `507`，不妨碍查看和撤销。操作预算独立计算。默认 `USAGE_WARNING_PERCENT=70` 时告警，`USAGE_LIMIT_PERCENT=85` 时暂停创建并将更新频率上限减半，`USAGE_EMERGENCY_PERCENT=95` 时暂停常规分享请求并返回 `503`。这三个值应严格递增且至多为 100。撤销仍需有效凭证，并受非法请求防护。每日新增分享计数单独封顶，不会触发全站暂停。

| 预算变量 | 默认值 | 统计范围 |
| --- | ---: | --- |
| `R2_A_MONTH` / `R2_B_MONTH` | 800,000 / 8,000,000 | 最近 32 个 UTC 日的写入与列举 / 缓存未命中的读取 |
| `WORKER_REQUESTS_DAY` | 100,000 | 当日分享 API 请求与可用的整个 Worker 请求样本取较大值 |
| `WORKER_CPU_P99_US` | 10,000 | 单次调用 CPU 时间的 P99 参考线，单位为微秒 |
| `DO_REQUESTS_DAY` | 100,000 | 当日协调器 RPC 次数。通常一次上传或查看有两次 RPC |
| `DO_ROWS_READ_DAY` / `DO_ROWS_WRITTEN_DAY` | 5,000,000 / 100,000 | 协调器当日 SQL 游标读写行数及计数器写入估算 |
| `DO_DURATION_GBS_DAY` | 13,000 | 当日实例存活时间按 128 MiB 折算的 GB·s 估计值 |
| `DO_STORAGE_BYTES` | 1,000,000,000 | 单个 SQLite 数据库容量参考线 |

## R2 免费额度保护

SM Board 的预算按当前 UTC 日期与之前 31 个完整 UTC 日累计。月初不清零。每次 PUT、GET 或 LIST 前，协调器先在 SQLite 中持久化预扣次数，失败尝试也计入，定时对账同样受限。缓存命中不消耗读取次数。修改配置只能在代码设定的最高预算之内生效。下表按默认值计算。

| 保护动作 | A 类操作 | B 类操作 |
| --- | ---: | ---: |
| 提醒管理员 | 560,000 | 5,600,000 |
| 暂停创建，降低更新频率 | 680,000 | 6,800,000 |
| 暂停分享读写和对账列举 | 760,000 | 7,600,000 |

任一类触线即生效。旧记录移出滚动窗口且其他配额充足后自动恢复。暂停期间保留已授权撤销和到期删除，删除对象当前免费。公开分享占用上限为 7 GB，含上传暂存。另为[私人云端工程库](private-projects.md)保留 2 GB。因存储上限暂停时仍可读取。普通编辑器与 JSON 保存均独立运行。

Cloudflare 的[消费限制](https://developers.cloudflare.com/billing/manage/spend-management/)目前不覆盖 R2。R2 的免费额度由整个账号共享。本地计数涵盖本站通过协调器发出的请求，其他桶、直接 API 操作及控制台操作会另占额度。若增加其他 R2 用途，请先下调以上限制并核对账号用量。不能据此承诺零费用。

## 可选的自动告警

如需主动推送，构建时设置 `SHARE_ALERT_WEBHOOK_ENABLED=true`，将管理员控制的 HTTPS 接收地址作为 `SHARE_ALERT_WEBHOOK` 加入部署密钥文件。默认关闭，未配置时仍可通过指标接口查看告警。每次维护合并发送至多一个 JSON 请求，字段 `service` 和 `alerts` 中只有服务名、指标名、告警级别、用量和 UTC 日序号。接收端应返回 2xx，并按日期、指标、级别去重。失败时保留最新告警，下一轮重试，不跟随重定向。检查 `usage.alertDeliveryFailedAt` 可发现投递失败。接收端可能有单独费用。

## 监控与处理

1. 设置独立的 Worker Secret `SHARE_ADMIN_TOKEN`，使用至少 32 字符的高强度随机令牌。通过 HTTPS 请求 `GET /api/shares/metrics`，使用 `Authorization: Bearer <token>` 请求头。未配置令牌时端点关闭。结果只含汇总数据。`storageBytes` 包含预留、待清理和外部对象。`active` 包含已过期但尚未清理的记录。`usage.created`、`abnormal`、`failures`、`throttled` 分别反映当日新增、异常输入、运行失败及限频次数。
2. 若要采集整站请求和 CPU 数据，设置 `SHARE_ACCOUNT_ID` 与 `SHARE_WORKER_NAME`（默认 `sm-board`），将仅有目标账号 **Account Analytics Read** 权限的 API 令牌保存为 Secret `SHARE_ANALYTICS_TOKEN`。定时任务通过 [Cloudflare GraphQL](https://developers.cloudflare.com/analytics/graphql-api/tutorials/querying-workers-metrics/) 获取 UTC 当天截至采样时的汇总数据，存入 `usage.analytics`。CPU 门限在样本达到 100 个请求后参与保护。未配置或采集失败时检查 Workers 控制台，不能将空样本理解为零用量。
3. 对接 Worker 日志时只保留必要的告警，关闭包含请求 URL 的调用日志。筛选 `SM_BOARD_SHARE_ALERT`，或定期检查 `usage.alerts`。按指标与级别去重，每个 UTC 日重置。系统不会自动发送邮件。若出现 `maintenanceFailure` 或连续多日未更新对账时间，检查 Cron、R2 绑定和额度。先关闭 `SHARE_CREATE_ENABLED`，必要时关闭 `SHARE_UPDATE_ENABLED`、`SHARE_VIEW_ENABLED`。紧急情况下令 `SHARING_ENABLED=false`，暂停全部分享读写，包括管理请求。保留清理任务，待核对指标后分阶段恢复。
4. 应用内计数用于提前保护。非关键统计会批量落盘，实例重启可能遗漏少量样本。GraphQL 可能采样或延迟。单桶协调器适用于当前小规模读写，高流量时应先压测并评估分区及统一容量预留。以 Cloudflare 计费面板为准，同时设置账户预算通知和边缘限流。其他服务会共享免费额度，应用内限额无法保证零费用。

参考 [R2 计价](https://developers.cloudflare.com/r2/pricing/)、[Workers 计价](https://developers.cloudflare.com/workers/platform/pricing/)、[Durable Objects 计价](https://developers.cloudflare.com/durable-objects/platform/pricing/) 与 [单实例限制](https://developers.cloudflare.com/durable-objects/platform/limits/)。
