# SM Board

**[在线使用 · sm-board.pages.dev](https://sm-board.pages.dev/)**　·　简体中文 / [English](README.en.md)

面向数字 IC 设计的状态机编辑器。在同一张图上查看跳转条件、优先级和各状态的输出值。

- **局部与全局优先级**　`P1`、`P2` 在每个状态内独立排序，`G1`、`G2` 在全图范围内排序。
- **自适应布局**　信号和备注可以单独显隐。状态框高度变化时，下方各列同步移动，保留原有间距。

<a href="https://sm-board.pages.dev/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/board-dark.png">
    <img src="docs/images/board-light.png" alt="状态图中的局部与全局优先级，以及每个状态的输出值" width="100%">
  </picture>
</a>

## 输出信号表

每行一个信号，每列一个状态。位宽、默认值和各状态的输出集中管理，信号顺序与状态图同步。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/signals-dark.png">
  <img src="docs/images/signals-light.png" alt="输出信号表按行列出信号，按列显示 S1 至 S6 的输出值" width="100%">
</picture>

## 版本对比

底部标签栏支持切换、复制和星标版本。任意两个版本都能并排查看状态图，也能逐项核对状态、跳转条件和输出值的变化。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/versions-dark.png">
  <img src="docs/images/versions-light.png" alt="版本对比高亮显示 S4 的输出值变化" width="100%">
</picture>
