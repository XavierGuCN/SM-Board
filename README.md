# SM Board

**[在线使用 · sm-board.xaviergu-cn.workers.dev](https://sm-board.xaviergu-cn.workers.dev/)**　·　简体中文 / [English](README.en.md)

面向数字 IC 设计的状态机编辑器。在同一张图上查看跳转条件、优先级和各状态的输出值。

- **FSM Lint**　画布右上角实时统计错误、警告和提示。点开后可定位到问题对象、查看遮蔽依据，或单独忽略并恢复某项提示。
- **状态编码**　从右侧 `States → State Encoding` 预览 Binary、One-hot、Gray（格雷码）和 Custom 码值。Gray 按状态列表顺序从零开始编码，相邻两项只改变一位。旧工程可在应用前对照旧列表编码，用 `Use old codes` 将旧值带入 Custom。
- **生成状态机代码**　选择 `Generate FSM code`，点图中的状态或连线可定位到代码，点代码也能回到图中。点击诊断可定位条件中的问题。若图上写的是说明，可在右侧面板单独填写 `RTL condition`，生成代码时优先使用此表达式。支持设置空格缩进和单语句分支的 `begin/end`，可复制或下载 `.sv`。生成器依次生成状态寄存器、组合次态逻辑和时序输出逻辑。
- **工程分享**　选择 `Share → Create link`，接收者打开链接即可查看，点 `Edit a copy` 可独立编辑。只有手动更新才会发布后续改动。分享包含隐藏信号与备注。
- **共享跳转条件**　框选来源状态，按 `G` 放置条件框，填写条件并选择目标。框宽跟随最长一行，按回车换行。`From all states` 包含当前和以后新增的所有状态，首个状态自动生成的 G1 默认使用此选项。`From all following states` 包含锚定状态自身及其后的状态，随状态顺序更新。自由模式下从各自的目标状态算起。取消勾选后，可逐个调整当前来源或切换规则。
- **共享航点**　从同一点出发的连线自动分叉，汇入同一点的连线共用一个箭头。全局条件用虚线汇合，优先级留在各自的条件框旁。拖动汇合点添加来源，按住 `Shift` 拖到状态框上可绑定位置。拖到对齐线再松手，可在吸附位置绑定。双击航点恢复自动布局。
- **局部与全局优先级**　`P1`、`P2` 在每个状态内独立排序，`G1`、`G2` 在全图范围内排序。拖动条件文字可沿连线调整位置，靠近两框间的居中位置时会吸附。松手后跟随布局自动居中，按住 `Alt` 可暂时关闭吸附。
- **自适应布局**　所有状态共用一份信号显示列表。多选状态后点 `Auto layout`，按当前顺序纵向居中排列。状态框变高时，下方各列同步移动。多行转移条件按实际高度撑开间距，上下各留约 20 px，内容缩短后自动收回。
- **状态分组**　选中多个状态，按 `Ctrl+G` 分组。组内对象可单独操作，点组名、边框或空白处可选中整组并设置外观。跨组条件在框外居中，间距随文字大小调整。
- **对齐**　拖动状态框或全局条件框，可以分别参考两个框的行和列，在交点吸附并查看两个方向的间距。按住 `Ctrl` 依次点选多个框，可在右键菜单中以第一个框为基准对齐。

<a href="https://sm-board.xaviergu-cn.workers.dev/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/board-dark.png">
    <img src="docs/images/board-light.png" alt="状态图中的局部与全局优先级，以及每个状态的输出值" width="100%">
  </picture>
</a>

## 输出信号表

在 **FSM Counter** 中添加共享计数器或看门狗，设定位宽、复位值和可选的同步复位条件。逐状态选择加一、复位或保持。用 `Unused` 标明当前状态不使用该计数器，计数值会保持到下一次操作或复位。**FSM Output** 支持置 0、置 1、保持和手写表达式。双击图上的输出值即可编辑，空白表示保持。

普通输出的 `(keep) 0` 表示沿每条来路进入该状态时，信号都已经为 0。`(set) 0` 表示至少有一条来路无法保证这一点。置 1 同理。在右侧 **Output signals** 中打开 **Mark Changes**，只高亮 `(set)`、计数器的 `Reset` 和 `Complex Behav`。第三段输出逻辑（Beta）生成代码时只为 `set` 写赋值，多个状态需要写同一个值时共用一个分支。

选择 **Complex Behav** 可以写下多行行为说明。生成器在对应的状态分支中保留注释和 TODO，具体逻辑由你补全。

默认每列一个信号，每行一个状态。支持切换行列、搜索和多选信号，按当前视图导出 CSV。筛选不影响画布上的信号显示。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/signals-dark.png">
  <img src="docs/images/signals-light.png" alt="输出信号表按列显示信号，按行显示各状态的输出值" width="100%">
</picture>

## 状态转移表

全局条件列在顶部。每个状态下的跳转缩进显示，依次列出优先级、目标状态和条件，备注另起一行。条件留空时，表格以灰色显示 `One Clock`，画布上带有感叹号。双击感叹号可确认下一拍跳转。确认前后生成的代码相同。

可在表中增删状态、全局条件和各状态下的跳转。添加跳转时可选已有目标或新建状态。拖动左侧手柄调整状态顺序或条件优先级。`P` 按来源状态分别排序，`G` 在全图统一排序。点击目标编号或 `G1` 等标记可跳到对应条目。

修改状态编号等同于拖动排序。例如输入 `S5` 会把状态移到第六行，其他状态依次让位。若要指定硬件编码，使用 `State Encoding → Custom`，编码随状态保留。名称、条件和富文本备注可直接编辑，与画布双向同步。支持全文搜索、整表打印和保存为 PDF。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/transitions-dark.png">
  <img src="docs/images/transitions-light.png" alt="状态转移表集中展示全局条件、状态备注和每条跳转的说明" width="100%">
</picture>

## 转移覆盖矩阵

按行查起点，按列查终点。鼠标移到绿底 ✓ 或空白格，立即显示起点和终点的全名，并列出触发条件或提示无转移。单击可收起详情。灰底 — 表示忽略自环。全局条件默认计入，仅覆盖其适用的来源状态。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/coverage-dark.png">
  <img src="docs/images/coverage-light.png" alt="转移覆盖矩阵左侧列出来源状态编号和名称，顶部列出目标状态编号" width="100%">
</picture>

## 版本对比

点击底栏的 **+** 新建空白画布，默认名称从 `V01 YYYY-MM-DD` 开始递增。双击标签可原位改名，按 **Enter** 或点击别处保存，按 **Esc** 取消。拖动标签可调整顺序，右键选择 **Duplicate** 复制指定画布。删除最后一张画布后，工程会保留并回到起始页。

任意两个版本都能并排查看状态图，也能逐项核对状态、跳转条件和输出值的变化。在 `Version history → Diagrams` 中切换到 `Behavior only`，可保留双图视口，只查看有效来源、优先级、状态编码及输出等逻辑变更。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/versions-dark.png">
  <img src="docs/images/versions-light.png" alt="版本对比高亮显示 S4 的输出值变化" width="100%">
</picture>
