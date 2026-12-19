# SM Board

**[Open SM Board · sm-board.xaviergu-cn.workers.dev](https://sm-board.xaviergu-cn.workers.dev/)**  ·　[简体中文](README.md) / English

A finite-state machine editor for digital IC design. See transition conditions, priorities, and per-state outputs on one diagram.

- **Shared transitions**  Select the source states, press `G` to place a condition, then enter the condition and choose a destination. Check `From all following states` to use every state after the target. The sources update as you add or reorder states.
- **Shared junctions**  Auto and Polyline transitions can split from one port or merge into a single arrow at a shared destination port. Conditions stay near each target for a split and near each source for a merge. Drag a dot onto another state to add a target or source.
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

## Transition table

Global conditions appear first, followed by each state’s notes and outgoing transitions. Click a destination ID to jump to that state, or a label such as `G1` to review the global condition.

Add states and global conditions directly in the table. Under any state, add a transition condition and choose an existing destination or create a new state.

Edit state IDs, names, conditions, and rich-text notes in place. Changes sync both ways between the table and the diagram. Search for specific entries, print the full table, or save it as a PDF.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/transitions-dark.png">
  <img src="docs/images/transitions-light.png" alt="Global conditions followed by state notes and descriptions of outgoing transitions" width="100%">
</picture>

## Transition coverage

Rows show sources and columns show destinations. Hover over a green check to see the transition conditions. Blank cells mean no transition. Gray dashes exclude self-loops. The matrix includes global conditions by default for their selected sources.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/coverage-dark.png">
  <img src="docs/images/coverage-light.png" alt="Coverage matrix with source IDs and names on the left and destination IDs across the top" width="100%">
</picture>

## Version comparison

Switch, duplicate, and star versions in the bottom tab bar. Compare any two diagrams side by side or review individual changes to states, transition conditions, and output values.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/versions-dark.png">
  <img src="docs/images/versions-light.png" alt="A version diff highlights a change to an output in S4" width="100%">
</picture>
