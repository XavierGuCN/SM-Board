# SM Board

**[Open SM Board · sm-board.pages.dev](https://sm-board.pages.dev/)**  ·　[简体中文](README.md) / English

A finite-state machine editor for digital IC design. See transition conditions, priorities, and per-state outputs on one diagram.

- **Local and global priorities**  `P1`, `P2`, … rank outgoing transitions from each state. `G1`, `G2`, … rank global conditions across the diagram.
- **Adaptive layout**  Show or hide individual signals and notes. When a state changes height, the rows below it move together across columns to preserve spacing.

<a href="https://sm-board.pages.dev/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/board-dark.png">
    <img src="docs/images/board-light.png" alt="Local and global priorities alongside state outputs on the canvas" width="100%">
  </picture>
</a>

## Output matrix

Each row represents a signal and each column a state. Manage bit widths, defaults, and per-state values in one table. Signal order stays in sync with the diagram.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/signals-dark.png">
  <img src="docs/images/signals-light.png" alt="The output matrix shows one column per state from S1 to S6" width="100%">
</picture>

## Version comparison

Switch, duplicate, and star versions in the bottom tab bar. Compare any two diagrams side by side or review individual changes to states, transition conditions, and output values.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/versions-dark.png">
  <img src="docs/images/versions-light.png" alt="A version diff highlights a change to an output in S4" width="100%">
</picture>
