# SM Board

**[Open SM Board · sm-board.xaviergu-cn.workers.dev](https://sm-board.xaviergu-cn.workers.dev/)**  ·　[简体中文](README.md) / English

A finite-state machine editor for digital IC design. See transition conditions, priorities, and per-state outputs on one diagram.

- **Shared transitions**  Select the source states, press `G` to place a condition, then enter the condition and choose a destination. Check `From all following states` to use every state after the target. The sources update as you add or reorder states.
- **Shared junctions**  Connect one port to several states with Auto or Polyline. Each condition appears after the split. Drag the dot onto another state to add a transition from the same source with the next priority. Drag it to empty space to move it or double-click to reset it.
- **Local and global priorities**  `P1`, `P2`, … rank outgoing transitions from each state. `G1`, `G2`, … rank global conditions across the diagram.
- **Adaptive layout**  Show or hide individual signals and notes. When a state changes height, the rows below it move together across columns to preserve spacing.

<a href="https://sm-board.xaviergu-cn.workers.dev/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/board-dark.png">
    <img src="docs/images/board-light.png" alt="Local and global priorities alongside state outputs on the canvas" width="100%">
  </picture>
</a>

## Output matrix

Signals appear in columns and states in rows by default. Swap the axes, filter signals by name or description, and export the current view as CSV. Filters leave the diagram unchanged.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/signals-dark.png">
  <img src="docs/images/signals-light.png" alt="The output matrix shows one row per state and one column per signal" width="100%">
</picture>

## State transition matrix

Rows are source states and columns are destinations. Green checks mark transitions. Blank cells mean no transition. Gray dashes exclude self-loops. The matrix includes global conditions by default, marking only their selected source states.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/transitions-dark.png">
  <img src="docs/images/transitions-light.png" alt="Muted green cells with check marks indicate transitions between states" width="100%">
</picture>

## Version comparison

Switch, duplicate, and star versions in the bottom tab bar. Compare any two diagrams side by side or review individual changes to states, transition conditions, and output values.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/versions-dark.png">
  <img src="docs/images/versions-light.png" alt="A version diff highlights a change to an output in S4" width="100%">
</picture>
