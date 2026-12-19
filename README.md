# SM Board

**[在线使用 · sm-board.xaviergu-cn.workers.dev](https://sm-board.xaviergu-cn.workers.dev/)**　·　简体中文 / [English](README.en.md)

面向数字 IC 设计的状态机编辑器。在同一张图上查看跳转条件、优先级和各状态的输出值。

- **共享跳转条件**　框选多个来源状态，按 `G` 放置条件框，填写条件并选择目标状态。勾选 `From all following states`，目标之后的状态会自动加入来源，新增或排序时同步更新。
- **共享航点**　从同一连接点拉出多条折线到不同状态，跳转条件会分别显示在分叉之后。把圆点拖到另一个状态即可从原状态新增跳转，优先级自动顺延。拖到空白处可移动航点，双击复位。
- **局部与全局优先级**　`P1`、`P2` 在每个状态内独立排序，`G1`、`G2` 在全图范围内排序。
- **自适应布局**　信号和备注可以单独显隐。状态框高度变化时，下方各列同步移动，保留原有间距。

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

## 状态机转移表

行是起点，列是终点。绿底 ✓ 表示有转移，空白表示没有。灰底 — 表示忽略自环。默认计入全局条件，按各条件选定的来源标记转移。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/transitions-dark.png">
  <img src="docs/images/transitions-light.png" alt="状态机转移表用低饱和度绿底对勾标明有转移关系的状态对" width="100%">
</picture>

## 版本对比

底部标签栏支持切换、复制和星标版本。任意两个版本都能并排查看状态图，也能逐项核对状态、跳转条件和输出值的变化。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/versions-dark.png">
  <img src="docs/images/versions-light.png" alt="版本对比高亮显示 S4 的输出值变化" width="100%">
</picture>
