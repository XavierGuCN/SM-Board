# SM Board

**[在线使用 · sm-board.xaviergu-cn.workers.dev](https://sm-board.xaviergu-cn.workers.dev/)**　·　简体中文 / [English](README.en.md)

面向数字 IC 设计的状态机编辑器。在同一张图上查看跳转条件、优先级和各状态的输出值。

- **共享跳转条件**　框选多个来源状态，按 `G` 放置条件框，填写条件并选择目标状态。勾选 `From all following states`，目标之后的状态会自动加入来源，新增或排序时同步更新。
- **共享航点**　折线从同一连接点分叉时，条件显示在各自的目标旁。多条折线汇入同一连接点时，入口只留一个箭头，条件显示在各自的来源旁。把分叉点拖到状态可添加目标，拖动汇合点则可添加来源。
- **局部与全局优先级**　`P1`、`P2` 在每个状态内独立排序，`G1`、`G2` 在全图范围内排序。拖动条件文字可沿连线调整位置，靠近中点时会自动吸附到 `50%`。按住 `Alt` 可暂时关闭吸附。
- **自适应布局**　信号和备注可以单独显隐。状态框高度变化时，下方各列同步移动，保留原有间距。
- **对齐**　拖动状态框或全局条件框靠近另一个框，拉远时仍可沿参考线吸附并查看间距。按住 `Ctrl` 依次点选多个框，可在右键菜单中以第一个框为基准对齐。

<a href="https://sm-board.xaviergu-cn.workers.dev/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/board-dark.png">
    <img src="docs/images/board-light.png" alt="状态图中的局部与全局优先级，以及每个状态的输出值" width="100%">
  </picture>
</a>

## 输出信号表

默认每列一个信号，每行一个状态。支持切换行列、搜索和多选信号，按当前视图导出 CSV。筛选不影响画布上的信号显示。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/signals-dark.png">
  <img src="docs/images/signals-light.png" alt="输出信号表按列显示信号，按行显示各状态的输出值" width="100%">
</picture>

## 状态转移表

全局条件列在顶部。每个状态下的跳转缩进显示，依次列出优先级、目标状态和条件，备注另起一行。条件留空时，表格和画布都显示 `One Clock`，表示下一拍跳转。保存时该字段仍为空。

可在表中增删状态、全局条件和各状态下的跳转。添加跳转时可选已有目标或新建状态。拖动左侧手柄调整状态顺序或条件优先级。`P` 按来源状态分别排序，`G` 在全图统一排序。点击目标编号或 `G1` 等标记可跳到对应条目。

状态编号、名称、条件和富文本备注都可直接编辑，与画布双向同步。支持全文搜索、整表打印和保存为 PDF。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/transitions-dark.png">
  <img src="docs/images/transitions-light.png" alt="状态转移表集中展示全局条件、状态备注和每条跳转的说明" width="100%">
</picture>

## 转移覆盖矩阵

按行查起点，按列查终点。绿底 ✓ 表示有转移，悬停可查看条件。空白表示没有转移，灰底 — 表示忽略自环。默认计入全局条件，仅标记其适用的来源状态。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/coverage-dark.png">
  <img src="docs/images/coverage-light.png" alt="转移覆盖矩阵左侧列出来源状态编号和名称，顶部列出目标状态编号" width="100%">
</picture>

## 版本对比

底部标签栏支持切换、复制和星标版本。任意两个版本都能并排查看状态图，也能逐项核对状态、跳转条件和输出值的变化。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/versions-dark.png">
  <img src="docs/images/versions-light.png" alt="版本对比高亮显示 S4 的输出值变化" width="100%">
</picture>
