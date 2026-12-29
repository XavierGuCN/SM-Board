# SM Board

**[Open SM Board](https://sm-board.xaviergu-cn.workers.dev/)** · [简体中文](README.md) / English

**Write the specification first. Generate RTL from the same design.** SM Board is a state machine editor for digital IC designers. Start with a transition table describing what each state does, when it exits and which outputs change. The diagram, coverage matrix, output table and RTL preview all follow that specification.

**Let the canvas handle spacing and routing.** Select a column of states and choose **Auto layout**. Multiline conditions get more room, and wires sharing a port branch or merge automatically. Below, three paths leave S0 and rejoin at S7. The shared abort condition appears just once, in G1.

![Three paths with shared junctions, grouped states, a global condition and per-state outputs](docs/images/diagram.png)

## Write the design in the transition table

Add states, choose destinations, drag branches into priority order and record the reasoning below each condition. Edits on the diagram flow back into the **Transition table**. Print the table for a design review.

![Global conditions, state descriptions and outgoing branches in priority order](docs/images/transition-table.png)

## Review the design from two angles

**Which transitions exist?** Read a row of **Transition coverage** to see where a state can go, or a column to see how it can be reached. Hover over S7 → S0 to see both the global `i_abort` and local `i_accept` conditions. A check mark means the design defines a transition. Simulation coverage is a separate question.

![The S7 to S0 cell shows both conditions that trigger the transition](docs/images/transition-coverage.png)

**Which outputs need a write?** Manage outputs and counters in **Output signals**. Filter the signals or swap rows and columns. Follow `o_busy` from S1 to S4. Both states specify 1, but `(set)` identifies the write in S1 and `(keep)` shows that S4 can retain the value.

![Per-state output values and counter reset, increment and hold actions](docs/images/output-signals.png)

## Catch problems before writing RTL

**FSM Lint** checks for unreachable states, incomplete conditions and priority conflicts. Select a finding to locate the affected branch. Here P1 matches every input that would trigger P2, so P2 can never win.

![FSM Lint explains why P1 shadows P2 and marks the affected branches on the diagram](docs/images/fsm-lint.png)

## Trace each branch to its RTL

Choose Binary, One-hot, Gray or Custom encoding and open **Generate FSM code**. Click a branch to find its RTL, or click the code to locate the branch. Use **RTL condition** to supply an exact expression while keeping a readable description on the diagram.

Copy or download a `.sv` snippet with the state register, combinational next-state logic and registered outputs. **Output generation is in beta.** Complex behaviors leave a placeholder with your notes for manual implementation.

![Split preview highlighting the S0 to S2 branch and its matching condition in the RTL](docs/images/generate-fsm.png)

## Review behavior across versions

Duplicate a canvas to preserve a baseline and star milestones. **Version history** shows individual changes and side-by-side diagrams. Choose **Behavior only** to focus on transitions, priorities, encodings and outputs while filtering out layout, color and ordinary note edits.

Below, S4 changes from writing 0 to retaining 1 on `o_busy`. The condition for S5 → S7 changes from `i_ready` to `i_valid_b`. Both changes are marked on the diagrams.

![Behavior diff highlighting the output and condition changes between V01 and V02](docs/images/behavior-diff.png)

---

No account is required to draw. **Save** writes the current canvas. **Back up history** keeps every version. **Share** publishes a read-only snapshot of the current canvas, including hidden signals and notes. Readers can edit an independent copy. You decide when to publish updates.

Press `?` in the editor for English and Chinese help · [Product requirements and acceptance criteria (Chinese)](docs/requirements.md)
