# SM Board

[Online editor](https://sm-board.xaviergu-cn.workers.dev/) · [简体中文](README.md) · [Requirements (Chinese)](docs/requirements.md)

SM Board is a browser-based finite state machine editor for digital IC design.

The transition table serves as both the design spec and the input to the RTL generator. Swap two branches in the table and the diagram updates their priority labels. The generated `if` and `else if` branches follow the same order. Edits on the diagram flow back into the table.

[![SM Board showing three branches from S0 merging at S7 and a shared return condition G1](docs/images/diagram.png)](https://sm-board.xaviergu-cn.workers.dev/)

## Features

- **State diagrams** — Automatic layout makes room for multiline conditions and adds junctions where wires branch or merge. A single reset or fault transition can apply to any subset of states.
- **Outputs and counters** — Define output values and counter actions per state. For constant outputs, the editor checks incoming paths to distinguish a required write `(set)` from a value the register can retain `(keep)`.
- **Transition Coverage** — Inspect direct transitions and their conditions by source and destination. Global conditions count by default. The matrix describes the design, independent of simulation coverage.
- **FSM Lint** — Locate unreachable states, shadowed branches, duplicate encodings and malformed conditions on the diagram.
- **Verilog generation** — Choose binary, one-hot, Gray or custom encoding. Trace a branch between the diagram and the generated RTL. The downloadable `.sv` snippet includes the state register, next-state logic and registered outputs (beta). Complex behaviors leave comments for manual implementation.
- **Version comparison** — Duplicate a canvas, star a revision and compare changes side by side. `Behavior only` filters out layout, colors and ordinary notes to show changes that may affect the hardware.

## Screenshots

| Transition table | Outputs and counters |
| --- | --- |
| ![Outgoing branches from S0 with priorities and design notes](docs/images/transition-table.png) | ![Output assignments and counter actions by state](docs/images/output-signals.png) |
| **Transition Coverage** | **FSM Lint** |
| ![Global and local conditions for S7 to S0](docs/images/transition-coverage.png) | ![Diagnostic explaining why P1 shadows P2](docs/images/fsm-lint.png) |
| **RTL preview** | **Behavior diff** |
| ![The S0 to S2 branch and its matching Verilog statement](docs/images/generate-fsm.png) | ![Changed output and transition condition across two versions](docs/images/behavior-diff.png) |

No sign-in is required. Save projects locally as JSON or share a read-only snapshot of the current canvas. Shared snapshots include hidden signals and notes.

Press `?` in the editor for help in English or Simplified Chinese.
