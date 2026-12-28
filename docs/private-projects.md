# 私人云端工程库

## 登录与保存

管理员在编辑器中连续点击五次 **SM Board**，再连续点击五次 **Sign in**，通过 Cloudflare Access 验证后直接进入 **My Projects**。点击 **Manage accounts** 管理普通账号，从管理页点击 **My Projects** 即可返回。管理员拥有自己的独立项目库，无需为自己注册普通账号。原有普通账号的工程仍归原账号所有。仅管理员可开设账号、重置密码、停用和恢复账号。用户登录 SM Board 后只能访问自己的私人云端工程和回收站。普通编辑器不会主动请求登录，也不会自动把本地工程加入项目库。云端项目与公开分享彼此独立。保存工程不会生成公开链接。分享和更新公开链接仍由所有者手动触发，公开内容只含当前画布。

- **My Projects** 显示私有工程、修改时间、压缩容量与回收站。点击名称会在本机新建独立工作区，保留原有草稿。新工作区默认开启 **Cloud Sync**，后续修改会保存到你打开的同一个云端工程。仅打开工程不会触发上传。更多操作可重命名、复制、下载或移至回收站。
- 工程库名称与各版本的画布名称分开保存。只有明确重命名时才修改库名。切换版本不会改名，下载历史备份会保留各版本的原名。
- **Draft changed elsewhere** 表示另一个标签页修改了本机工作区。先另存 JSON 再刷新。继续编辑时，浏览器会把即将替换的画布保留到 **Local copies**，名称以 `(Recovered)` 结尾。恢复副本只包含该画布，独立于原文件、云同步和历史版本。存储空间不足时请使用 **Save as…**。
- 拖动底部画布标签调整顺序，或聚焦标签后按 Alt 和左右方向键。版本历史仍按时间排列。历史备份和云工程可选的 `tabOrder` 记录显示顺序，0 代表首张画布，1 开始的序号对应按时间排列的版本。导入时会重新映射本机 ID。
- **Save to Cloud** 保存当前工程的所有画布、标签名称、星标、顺序、当前选择及版本编号进度。首画布和其他画布一样可以重命名或删除。没有画布的工程也可以保存，打开时会进入工程起始页。每次成功更新替换云端快照。已删除的历史版本不会在后续快照中保留。需要长期存档某一版时请复制项目并下载备份。
- **Cloud Sync** 可随时关闭。新建和导入的本地工程仍需手动开启，开启时会立即保存。
- **Syncing…** 表示还有改动等待上传或正在上传。结束编辑、关闭弹窗约三秒后开始上传。连续编辑时会合并保存。
- **Saved to cloud** 表示当前内容已在云端保存。请等到看到这条提示再关闭页面。在等待上传期间刷新页面，同一登录会话下会继续同步该工作区的待上传内容。
- **Sync paused** 表示同步遇到错误或其他设备已修改同一工程。请检查提示，用 **Save to Cloud** 重试。遇到版本冲突时，可从项目库打开最新版或把本机工作另存为副本。
- **Sign out** 撤销当前浏览器的云端会话并关闭其同步。原有本机草稿、下载文件和浏览器版本历史保留。请使用可信的设备或独立浏览器配置文件。丢失设备时请管理员停用账号或重置密码，以撤销该账号在所有设备上的会话。
- **Save** 用于保存本地 JSON。仅本地工程有未写入 JSON 的改动时，按钮才显示红点。已关联云端的工程通过项目名下方的状态提示保存进度，关闭同步后也不显示红点。

## 数据边界

每个项目含版本最多 8 MiB 未压缩 UTF-8 数据，最多 1,024 个版本。每个画布沿用[结构限制](sharing-limits.md)。本地 JSON、历史导入和编辑不受云端上限影响。浏览器空间不足时可从项目库直接下载。云端读取时使用独立本地工程 ID，不继承原设备的文件句柄、公开链接管理凭证或自动同步权限。

已保存的工程与回收站均无到期时间。回收站保留数据并计入容量。后台仅清理被新快照替换的旧对象、写入失败和已中断的临时对象。对账遇到未知对象时保留并计入容量。请勿对私人桶配置对象过期规则。服务依赖 Cloudflare 账号及资源持续可用，重要项目应另存离线备份。

## 登录与权限边界

- 普通用户使用管理员建立的用户名和密码，通过主站登录。用户名不区分大小写，限 3 至 48 个英文字母、数字、点、下划线和短横线。创建账号或重置密码时需输入两次。新密码限 6 至 128 个字符，确认和登录时忽略大小写。建议使用长且独立的密码。旧密码在重置前仍区分大小写。后台使用独立随机盐和 PBKDF2-HMAC-SHA256（600,000 轮）。云端原生接口不支持所需轮数时使用相同参数的 @noble/hashes 实现。仅保存盐与校验值。管理员不能查回原密码。
- 普通用户登录有效期从登录起固定 30 天，每个账号最多同时保持 32 个会话。Cookie 使用 Secure、HttpOnly、SameSite=Strict 和 __Host- 前缀。服务端存会话摘要。每个 IP 每 15 分钟最多 10 次尝试，全站每分钟最多 60 次尝试。停用或重置密码撤销全部会话，工程保留。
- 云端权限取自服务端会话与不可变账号 ID。所有工程请求同时校验请求头中的预期用户，避免同一浏览器切换账号后旧标签页误写。R2 和 SQLite 资源由站点运营者管理，不提供端到端加密。管理员控制台没有读取用户工程的接口。管理员可重置密码，持有基础设施权限的人员仍有可能接触数据。
- 本机草稿与 IndexedDB 历史仍采用原编辑器的浏览器级存储。共用设备时使用不同浏览器配置文件。本机工程并不受云端账号隔离保护。
- 管理员使用独立的 Access 会话，时长由 Cloudflare Access 策略决定。两个 Worker 均校验 Access 签名、签发者、受众、到期时间及唯一授权邮箱。使用签发者和主体标识的摘要关联独立工程库。管理页用表单向主站提交一次性凭证，限 60 秒内使用。主站仅接受管理站来源，管理员工程库的登录有效期和普通账号一样最长为 30 天。如果 Access 应用令牌更早到期，工程库会话随之到期。重新打开工程库不会延长令牌有效期。管理员工程库会话不能调用账号管理接口。普通用户不通过 Access。不要把整个公开站点放到 Access 后面。

## 费用及部署

[Zero Trust Free](https://developers.cloudflare.com/cloudflare-one/setup/) 包含最多 50 个用户席位。按[席位计数规则](https://developers.cloudflare.com/cloudflare-one/faq/getting-started-faq/)多个设备上的同一身份占一个席位。只让管理员使用 Access 时，普通 SM Board 账号不消耗 Access 席位。确认免费方案后再开通，Cloudflare 可能要求付款信息。R2、Workers 和 Durable Objects 有各自的用量限制。

1. 使用独立的 R2 Standard 私有桶，默认名为 `sm-board-projects`。关闭 r2.dev、公开域名及对象过期。分享桶仍使用 `sm-board-shares`。两者不得指向同一个桶。保留既有 `ShareCoordinator` 及实例名 `sharing-v1`，以维持索引、会话与操作配额。公开分享限制为 7 GB，私人库全体账号合计 2 GB，含暂存对象与回收站。可用 `PRIVATE_STORAGE_BYTES` 降低私人库容量。两者共用[操作保护](sharing-ops.md)。
2. 单独为 `sm-board-admin` Worker 的 workers.dev 主机启用 [Cloudflare Access](https://developers.cloudflare.com/workers/configuration/cloudflare-access/)，只允许指定管理员邮箱。将该应用的 [Session duration](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/) 设为 30 天（API 值 `720h`），让管理员策略沿用应用的时长。无需修改组织的全局会话设置。已有登录沿用原到期时间，重新验证后新签发的令牌才使用新时长。可用 [One-time PIN](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/) 或现有身份提供商。启用前无有效管理员令牌，管理接口拒绝请求。不得配置 Bypass。生产部署前先取得站点所有者确认。
3. 两个 Worker 都需要相同的 `PRIVATE_ADMIN_ORIGIN`（仅 HTTPS 源，无末尾斜线）、`ACCESS_TEAM_DOMAIN`（仅团队域名，如 team.cloudflareaccess.com）、`ACCESS_AUD`（管理员应用的 AUD 标签）。`ACCESS_ADMIN_EMAIL` 为两边的 Secret。两边均核对 JWT 签名、签发者、受众、用户和有效期。管理员 Worker 通过服务绑定 `BOARD` 连接主站，无 R2 绑定。禁止缓存私人接口或记录请求体、密码、JWT 和 Cookie。
4. 主站设置 `PRIVATE_ENABLED=true`，按[已有部署流程](sharing.md)保留公开分享和原来的密钥，使用 `npm run build:worker`。单独使用 `npm run build:admin` 生成管理员 Worker，确认 `BOARD` 指向 `sm-board`。两次构建共用 .cloudflare/output，每次均须在下一次构建前保存或部署对应产物。先复核目标 Worker 和绑定。将 `PRIVATE_ENABLED` 改为 `false` 可暂停私人服务，保留桶和协调器。公开分享仍然独立运行。
5. 部署后，未登录访问管理站应由 Access 提示身份验证。管理员首次通过 Access 打开管理站的 /library 后，应直接看到独立工程库。验证保存、重新登录、管理账号和退出。管理站根路径仍为账号管理页。

## 本地验收

`npm run test:private` 启动临时 Miniflare 和 Chromium。测试生成本地 RSA 密钥和临时用户，模拟 Access 签发，实际执行两套 Worker 的 JWT 验证及 SQLite 和 R2 逻辑。测试入口不在生产构建中。可通过 `SM_BOARD_FIXTURE_DIR` 指向 A.json 和 B.json 的父目录进行可选回归。使用 `npm run test:share` 复测公开分享。
