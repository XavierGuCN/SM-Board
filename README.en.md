# SM Board

[Open SM Board](https://sm-board.xaviergu-cn.workers.dev/) · [简体中文](README.md)

SM Board is a finite state machine editor for digital IC design. Automatic layout and routing save you from moving states and redrawing wires by hand after each revision.

Manage states and outputs together, compare behavior across revisions, check the design with Transition Coverage and FSM Lint, and generate Verilog directly from the same project.

## Automatic layout and routing

The editor adjusts spacing when a condition between states wraps onto several lines or a state gains another output. Wires that share a port branch or merge at automatically placed junctions.

[![Three paths leave S0 and merge at S7, with the grouped states aligned in columns](docs/images/diagram.png)](https://sm-board.xaviergu-cn.workers.dev/)

## Versions and behavior diff

Duplicate a canvas to try a change and keep the original as a baseline. Compare revisions side by side. `Behavior only` filters out layout, styling and ordinary notes to highlight changes to conditions, priorities, state encodings and output assignments.

![The two revisions differ in the output at S4 and the condition from S5 to S7](docs/images/behavior-diff.png)

## Outputs and counters

Define output values and counter actions for each state. SM Board checks incoming paths to identify which registers need a write. S1 and S4 both require `o_busy` to be high. S1 sets it `(set)`, and S4 retains it `(keep)`.

![Output assignments and cycle_cnt actions for each state](docs/images/output-signals.png)

## Transition Coverage

Read a row to see where a state can go next, or a column to see which states can reach it directly. Hover over S7 → S0 to see both the global `i_abort` condition and the local `i_accept` condition.

![The S7 to S0 cell lists both G1 and P1](docs/images/transition-coverage.png)

## FSM Lint

Find unreachable states, shadowed branches, conflicting encodings and malformed expressions. Select a diagnostic to locate the branch. Here P1 tests `i_req`, so it wins every time P2's condition `i_req && i_sel == 1` is true.

![FSM Lint shows the conditions for P1 and the branch it shadows, P2](docs/images/fsm-lint.png)

## Verilog generation

Generate the state register, combinational next-state logic and registered outputs directly from the design. Choose binary, one-hot, Gray or custom encoding. Select a branch in the diagram to find its RTL, or select the code to locate the branch.

Output generation is in beta. Complex behaviors leave a placeholder branch with your notes in the `.sv` file.

![The S0 to S2 transition and its matching Verilog branch highlighted side by side](docs/images/generate-fsm.png)
