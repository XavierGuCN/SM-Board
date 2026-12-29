# SM Board

**[Open SM Board · sm-board.xaviergu-cn.workers.dev](https://sm-board.xaviergu-cn.workers.dev/)**  ·　[简体中文](README.md) / English

A finite-state machine editor for digital IC design. See transition conditions, priorities, and per-state outputs on one diagram.

- **FSM Lint**  Open the summary in the upper-right corner of the canvas. Locate an issue, inspect the evidence for a shadowed branch, or ignore and restore individual findings.
- **State Encoding**  Open `States → State Encoding` in the sidebar to compare Binary, One-hot, Gray, and Custom codes. Gray starts at zero and changes one bit between adjacent entries in the state list. For older projects, choose `Use old codes` to preview the original list-based values in Custom before applying them.
- **FSM code**  Choose `Generate FSM code` to explore the diagram and Verilog side by side. Click a state, transition or code line to find its match. Select a diagnostic to locate the issue. To keep a description on the diagram, enter a separate `RTL condition` in the inspector for code generation. Set indentation and choose whether single-statement branches use `begin/end`, then copy or download the `.sv` file. The generator emits the state register, combinational next-state logic and registered outputs.
- **Project sharing**  Choose `Share → Create link` to share a read-only snapshot. Anyone with the link can see hidden signals and notes and use `Edit a copy` to work independently. Changes stay local until you update the link.
- **Shared transitions**  Select the source states, press `G` to place a condition, then choose a destination. The box fits the longest line. Press Enter to break the expression across lines. `From all states` includes current and future states and is the default for the first state's automatic G1. `From all following states` includes the anchor and every state after it in State order. In Free mode, the range starts at each target. Uncheck the active rule to edit the current sources or switch rules.
- **Shared junctions**  Auto and Polyline transitions can split from one port or merge into a single arrow. Global conditions share a dashed line and keep their priorities near each box. Drag a merge dot to add a source. Shift-drag a dot onto a state to anchor it in place, or onto an alignment guide to anchor it at the snapped position. Double-click to reset.
- **Local and global priorities**  `P1`, `P2`, … rank outgoing transitions from each state. `G1`, `G2`, … rank global conditions across the diagram. Drag a condition along its line to reposition it. Release at `Center` to keep it centered between the boxes as they move. Hold `Alt` to bypass snapping.
- **Adaptive layout**  One set of visible signals applies to all states. Choose `Auto layout` to center selected states in a column. When a state changes height, the rows below move together across columns. Multiline conditions expand the gap to leave about 20 px above and below the text. The gap shrinks as the text gets shorter.
- **State groups**  Select states and press `Ctrl+G`. Edit objects individually or click the title, border, or empty space to select and style the whole group. The gap between frames adjusts to fit the condition centered between them.
- **Alignment**  Align a state or global condition with the row of one box and the column of another. Snap to their intersection to see both gaps. Ctrl-click boxes in order, then right-click to align them to the first one.

<a href="https://sm-board.xaviergu-cn.workers.dev/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/board-dark.png">
    <img src="docs/images/board-light.png" alt="Local and global priorities alongside state outputs on the canvas" width="100%">
  </picture>
</a>

## Output matrix

Use **FSM Counter** for a shared counter or watchdog timer. Set the width, reset value and optional synchronous reset condition, then choose Increment, Reset or Hold per state. Choose `Unused` when a state does not use the counter. It retains its value until the next action or reset. **FSM Output** supports 0, 1, Hold and custom expressions. Double-click any value on the diagram to edit it. Empty cells hold the previous value.

For an ordinary output, `(keep) 0` means every path into the state already supplies 0. If any path may supply a different value, the cell shows `(set) 0`. The same rule applies to 1. Under **Output signals**, turn on **Mark Changes** to highlight only `(set)`, counter `Reset` and `Complex Behav`. The Part 3 generator (Beta) skips redundant writes and combines states that set the same value into one branch.

Select **Complex Behav** to describe an action. The generator adds a TODO and your notes to the corresponding state branch for you to complete in RTL.

Signals appear in columns and states in rows by default. Swap the axes, filter signals by name or description, and export the current view as CSV. Filters leave the diagram unchanged.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/signals-dark.png">
  <img src="docs/images/signals-light.png" alt="The output matrix shows one row per state and one column per signal" width="100%">
</picture>

## Transition table

Global conditions appear first. Each outgoing transition is indented under its state and shows the priority, destination, and condition, with the note below. A blank condition shows a gray `One Clock` placeholder in the table and an exclamation mark on the diagram. Double-click the mark to confirm the transition on the next clock. Confirmation leaves the generated code unchanged.

Add or delete states, global conditions, and outgoing transitions in the table. Choose an existing destination or create one as you add a transition. Drag the handles on the left to reorder states or change priorities within one state (`P`) or across the diagram (`G`). Click a destination ID or a label such as `G1` to jump to its entry.

Editing a state number moves the row. Enter `S5` to move a state to the sixth position. Other rows shift automatically. Use `State Encoding → Custom` to keep hardware codes attached to states when you reorder them. Edit names, conditions, and rich-text notes in place. Changes sync both ways with the diagram. Search the table, print it, or save it as a PDF.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/transitions-dark.png">
  <img src="docs/images/transitions-light.png" alt="Global conditions followed by state notes and descriptions of outgoing transitions" width="100%">
</picture>

## Transition coverage

Rows show sources and columns show destinations. Hover over a green check or a blank cell to see both full state names and either the conditions in priority order or “No transition”. Click to dismiss. Gray dashes exclude self-loops. The matrix includes global conditions by default for their selected sources.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/coverage-dark.png">
  <img src="docs/images/coverage-light.png" alt="Coverage matrix with source IDs and names on the left and destination IDs across the top" width="100%">
</picture>

## Version comparison

Click **+** in the bottom bar to add a blank canvas. Default names start at `V01 YYYY-MM-DD`. Double-click a tab to rename it in place. Press **Enter** or click elsewhere to save, or press **Esc** to cancel. Drag tabs to reorder them, or right-click a tab and select **Duplicate** to copy it. Deleting the last canvas returns you to the start page without deleting the project.

Compare any two diagrams side by side or review individual changes to states, transition conditions, and output values. In `Version history → Diagrams`, switch to `Behavior only` to inspect effective sources, priorities, state codes and outputs without losing your zoom or pan.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/versions-dark.png">
  <img src="docs/images/versions-light.png" alt="A version diff highlights a change to an output in S4" width="100%">
</picture>
