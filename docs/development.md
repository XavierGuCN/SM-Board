# 开发与发布

## 需求与交付

以[产品需求与验收](requirements.md)为准。需求变更与功能实现一起提交，在对应章节写清用户的操作、结果、例外和验收场景。按[仓库维护约定](../AGENTS.md)同步中英文帮助、README 与受影响的截图。

## 运行和构建

推荐使用 Node.js 24，最低版本为 22.19。在解压后的项目目录执行以下命令。

```sh
npm ci
npm run dev
```

浏览器打开 http://localhost:3000 。如需创建生产版本，先停止开发服务器，然后执行以下命令。

```sh
npm run build
npm start
```

生产服务器默认使用 3000 端口，可用环境变量 PORT 指定其他端口。构建产物位于 dist，其中 index.html 可独立打开。项目菜单中的 **GitHub** 链接会在新标签页打开 [SM Board 仓库](https://github.com/XavierGuCN/SM-Board)。

## Cloudflare 部署

[线上应用](https://sm-board.xaviergu-cn.workers.dev/) · [发布记录](https://github.com/XavierGuCN/SM-Board/actions/workflows/pages.yml) · [线上提交号](https://sm-board.xaviergu-cn.workers.dev/version.json)

向 `main` 提交拉取请求或推送代码时，**Publish SM Board** 会构建编辑器与 Worker，运行 Node 测试，并用 Chromium 和 Icarus Verilog 验证生成的 RTL。只有推送到 `main` 且验证通过后，发布任务才会把 HTML 和源码 ZIP 发布到 Cloudflare，然后检查线上提交号。打开网站或刷新页面可加载新版本。Cloudflare 的不同节点可能需要约一分钟同步。

线上应用由 Cloudflare Worker `sm-board` 提供。`cloudflare/site.mjs` 定义站点地址，发布脚本和 Worker 使用同一个地址校验发布目标。Worker 验证 GitHub Actions 签发的短期 OIDC 令牌，核对仓库、分支、工作流、提交及构建内容后，将 HTML、源码 ZIP 和提交号一起写入 Workers KV 的 `RELEASES` 绑定。KV 仅存放应用发布包。读取失败时，Worker 通过 `ASSETS` 提供上一次随入口部署的静态备用版本。

分享服务需要单独部署 Worker。推送应用代码只更新静态发布包，无法自动更新服务端逻辑、绑定或计划任务。保持原工作流路径，延续发布身份和运行序号。具体步骤和费用见 [分享服务](sharing.md)，本地端到端测试使用 `npm run test:share`。

### 从原站迁移项目

[原 Pages 站点](https://sm-board.pages.dev/) 保留供导出旧项目。
画布和版本历史与浏览器及站点地址关联。迁移到新地址前，在原站点的「版本历史」中选择「备份历史」，在新站点的项目菜单中导入备份。没有保存过版本时，直接导出项目 JSON 后再导入即可。

## 验证

先运行开发或生产服务器，再在另一个终端执行 npm test。测试默认连接本地 3000 端口，可通过 TEST_URL 指定其他地址。若没有系统 Chromium，先运行 npx playwright install chromium。

本地执行发布前检查需要 Chromium 及 Icarus Verilog（`iverilog`、`vvp`）。浏览器只加载本地构建，测试数据由脚本生成。测试覆盖 One Clock 确认、重新加载和下载，以及全局保持、分支优先级、非法编码恢复和两种分支格式。

```sh
npm run build:cloudflare
npm run build:edge
node --test scripts/*.test.mjs
npm run test:rtl
```

## FSM 检查、编码与行为对比

- 画布右上角的 **FSM Lint** 默认收起。点击摘要显示可调高度的检查区。点行或按 Enter 定位，用行首的箭头展开证据。点关联对象可在多个来源、分支或冲突状态之间跳转。在检查区内按 Esc 可关闭。关闭后不保留图上标记。Ignore 和 Restore 是可撤销的工程编辑。
- 修改编号和拖动状态共用同一套排序逻辑。输入 `S5` 或 `5` 移动到第六行，重排时数字编号从 S0 连续分配。旧工程打开时保留原编号，可用 **Renumber** 按当前顺序重新编号。自定义名称、转移、备注、输出和 Custom 编码通过内部 ID 跟随状态。
- 右侧 **States → State Encoding** 预览当前值和待应用值。Binary 取显示编号的十进制数值，One-hot 取对应位。S15 分别对应 15 和 32768。Gray 按状态列表中的位置 `i`（从零开始）取 `i ^ (i >> 1)`，最少 1 位，预览和 RTL 默认显示二进制。相邻列表项之间只改变一位，跨项跳转不保证只变化一位。调整状态顺序会重新计算格雷码。Custom 的位宽为 1–1024，输入支持十进制、`0x`、`0b` 和无符号 Verilog 的 b、d、h 字面量。1024 位限制用于约束移位、表格渲染及代码长度。Binary 和 One-hot 保留编号缺口，初态独立指定。
- 旧工程缺少 `encoding` 时按 Binary 读取。旧生成器按列表位置赋值。两种映射有差异时，生成预览和设置里都会列出变化。需要保留旧值时点 **Use old codes → Apply**，将旧列表映射固化为 Custom。编辑前建议核对实际硬件使用的编码。新增状态需补齐 Custom 值，删除只移除对应项。冲突或缺值会阻止 RTL 生成，即使对应提示已经忽略。
- **Version history → Diagrams** 双图模式提供 All changes 和 Behavior only。前者保留完整文档差异，后者使用稳定 ID 对齐，逐目标比较来源集合，按来源比较共同生效分支的相对顺序，逐状态比较有效编码和输出。两个范围共享视口。表达式改写保留原文供复核，无法据此证明逻辑等价。

### 全局条件的来源与 RTL

- `From all states` 覆盖现有和新增状态，生成时只判断条件。首个状态自动创建的 G1 默认采用此规则。与异步复位完全相同的 G1 仍与复位分支合并。
- `From all following states` 从锚定状态自身开始，按 State order 包含其后的所有状态。自由模式下每条线从自己的目标状态算起。旧工程中的动态规则也采用这个包含起点的范围。切换锚定状态会改变来源，移动框的位置不会。
- 对于动态后续来源，Binary 和 One-hot 始终使用 `cur_state >= STATE_NAME`。旧工程若存在乱序的历史编号，建议先按当前列表重新编号，确保范围比较与列表一致。Gray、Custom 和手动勾选的来源逐项列出。未定义码也可能满足全局条件或范围比较，未命中全局分支时仍通过 `case` 的 `default` 返回初始状态。
- 取消动态选项时保留当前选中的状态 ID。之后新增状态不会自动加入。多个自由模式目标取消动态选项后共用当前来源的并集。

全局条件框的出线端点位于目标状态的分组内时，转移标签在组内避让状态和组标题。出线端点位于分组外时，标签继续使用条件框与分组之间的空隙。锚定和自由模式采用相同的判断。

纵向跨组连线从两个外框开始量间距。每端的自动分叉或汇合点占用半个 Vertical gap，手动移动后按实际位置计算。条件文字在剩余线段中居中，上下各预留至少 20 px。并行分支按所需空间的最大值撑开，自动增加的空间可随文字缩短或航点移回而收回。

Block guides 在新画布上默认关闭。Auto 只在拖动状态时绘制分块线，Always 持续显示。该设置不改变分块布局或导出的图片。

生成代码时，普通或全局转移条件若触发 `RT03`（疑似说明文字），对应分支行末会保留一条 `// SM-Board-Todo: Looks like diagram text. Enter an RTL condition in the inspector.`。预览、复制和下载内容一致。可在 **RTL condition** 填入有效表达式，保留图中原文并消除对应提醒。

### 分析边界

`fsmSemantics.js`、`priorities.js` 和 `conditionText.js` 提供有效条件、原始字段、复位合并和实际 G/P 顺序。`stateEncoding.js` 为检查器、对比和代码生成提供同一组精确码值。Lint 在本地内嵌 Worker 中运行，输入只含分析所需字段。提交后短暂防抖，切换工程和版本时丢弃旧任务。分析失败可在面板内重试。

| 规则 | 范围 |
| --- | --- |
| ST01–09 | 初态、重复 ID 或名称、悬空引用、可达性、孤立状态、无出口、重复转移、潜在封闭环 |
| GL01–05 | 空来源、无目标、可能自保持、无条件覆盖、同一工程编辑前后的 following 来源增减 |
| PR01–04 | 非末位无条件、完全遮蔽、部分重叠及矛盾。检查布尔合取、同变量常量及位宽已知的无符号区间 |
| RT01–07 | 基础表达式错误、疑似赋值和说明文本、RTL 符号、已知位宽、未确认 One Clock、未定义输出 |
| EN01–03 | 编号和位宽上限、实际码值冲突、无效或未填写的 Custom 值 |
| AL01 | 分析受限。宏、函数、X/Z、类型不明确的比较、复杂表达式或超出预算的条件保留可能路径 |

PR03 只提示 G 与 G、同一状态下 P 与 P 的部分重叠。检查 P 时，先排除已被全局条件接管的输入。若一个或多个高优先级条件覆盖了某条分支的全部输入，仍会报告完全遮蔽警告。

检查器不执行输入表达式。单个条件的证明预算包含 128 个词法单元及最多 64 个区间片段，另设全图工作量上限。没有完整输入字典，未声明的外部输入不能据此判错。检查不能替代完整的 SystemVerilog 编译、仿真或形式验证。

### 兼容与发布顺序

信号可选字段 `kind` 为 `counter` 或 `output`，省略时按普通输出解析。计数器可用 `resetCondition` 指定同步复位条件。每个信号的 `defaultValue` 作为复位值。Part 3 按低有效异步复位、计数器同步复位、当前状态、保持的优先顺序生成时序逻辑。状态值保存在原有 `values` 字符串表中。计数器预设为 `Increment`、`Reset`、`Hold`、`Unused`。后两种均不生成状态赋值分支，仍执行复位。将计数器改为普通输出时，`Unused` 转为 `Hold`，避免将其解释为 RTL 标识符。空串按保持处理。两类信号的 `Complex Behav` 单元格可在状态的 `outputNotes` 中以信号 ID 保存最多 4096 字符的说明。切换其他行为或删除信号会同时删除对应说明。

`outputAction.js` 按信号追踪进入各状态时寄存器的可能值。复位值是初始状态的一条入口，其他入口来自普通连线和按来源展开的全局条件。沿 `Hold` 和空值传递原值，遇到自定义表达式、复杂行为或来源不明时保守处理。只有每条路径都保证已达到目标值时，普通输出才标记为 `(keep)`。此分析不求解跳转条件，可能保留冗余赋值。标记只用于展示和生成代码，工程 JSON 与 CSV 仍保留原值。`Output signals` 下的 `Mark Changes` 仅高亮 `(set)`、计数器的 `Reset` 和两类信号的 `Complex Behav`，数值及其背景色不变。该选项默认关闭，编辑器在本机记住选择，分享页仅临时应用。相同目标值的 `(set)` 状态共用一个赋值分支，普通输出由寄存器隐式保持。计数器行为独立处理。

生成器将复杂行为写为带 TODO 和逐行注释的空分支，手动补全前相当于保持。手写表达式只有基本语法和位宽检查，仍需在目标工程编译验证。超过 4096 个单元格时合并相邻同值分支。第三段超过 40000 行或 2 Mi 个字符会整体省略并显示错误，避免预览冻结或导出被截断的分支。

工程可选字段包括 `encoding` 和 `lintIgnores`。编码的 `mode` 仅允许 `binary`、`one-hot`、`gray`、`custom`。自定义 `width` 与 `customByStateId` 同时保存，映射的键是状态内部 ID，值是规范十进制字符串。自动模式可保留已提交的 Custom 映射。忽略记录最多 2048 项，每项保存规则编号和包含稳定 ID 与语义依赖的 128 位摘要。历史记录失配后不再静默忽略新问题，后台检查不会写回工程。界面筛选、视口、诊断结果和比较范围均不保存到工程中。

本地导入、云端历史各版本和只读分享共用 `files.js` 的字段校验，保留历史包版本和原容量限制。旧 Worker 会拒绝带新字段的快照，旧前端重新保存也可能丢失配置。正式升级时先备份历史，先更新含校验器的 Worker，随后更新静态包并刷新其他设备上的旧页面。不能只发布前端。无需新建云资源或修改存储绑定。

在本地构建并启动后，可分组运行以下回归。分享和私有库使用本地模拟环境，顺序执行以免多次重建同一目录。

```sh
node --test scripts/*.test.mjs
npm run test:rtl
npx playwright test tests/fsm-lint.spec.js tests/state-encoding.spec.js tests/fsm-code.spec.js tests/one-clock.spec.js
npx playwright test tests/version-*.spec.js tests/versions.spec.js
npm run test:share
npm run test:private
```
