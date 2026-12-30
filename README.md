# SM Board

[打开 SM Board](https://sm-board.xaviergu-cn.workers.dev/) · [English](README.en.md)

SM Board 是面向数字 IC 设计的有限状态机（FSM）编辑器。它自动排版和布线，改版时不必手动重画状态图。

在同一工程里管理状态和输出信号、对比版本间的行为变化。通过 Transition Coverage 和 FSM Lint 检查设计后，可直接生成三段式 Verilog。

## 自动排版与布线

两框之间的转移条件从一行变成三行，或是状态框里多了一路输出，画布都会自动留出空间。多条连线共用同一个端点时，编辑器会在分叉和汇合处布置航点。

[![从 S0 分出的三条路径在 S7 汇合，组内各列保持对齐](docs/images/diagram.png)](https://sm-board.xaviergu-cn.workers.dev/)

## 版本管理与行为对比

复制画布保留原版，在副本上修改设计。两版状态图可以并排对比，`Behavior only` 会过滤掉位置、样式和普通备注的变化，突出转移条件、优先级、状态编码和输出赋值的差异。

![V01 与 V02 的行为差异，S4 的输出和 S5 到 S7 的转移条件发生变化](docs/images/behavior-diff.png)

## 输出信号与计数器

为每个状态指定输出值，设置计数器何时复位、自增或保持。SM Board 会沿转移路径判断哪些输出需要重新赋值。图中 S1 和 S4 都要求 `o_busy` 为 1，S1 需要置位 `(set)`，S4 只需保持 `(keep)`。

![输出信号表按状态列出 o_busy 等信号的赋值和 cycle_cnt 的动作](docs/images/output-signals.png)

## Transition Coverage

按行查看一个状态能直接跳到哪里，按列查看哪些状态能跳到这里。悬停在 S7 → S0 这一格，可以同时看到全局条件 `i_abort` 和局部条件 `i_accept`。

![S7 到 S0 的覆盖单元格列出 G1 和 P1 两个条件](docs/images/transition-coverage.png)

## FSM Lint

检查不可达状态、优先级遮蔽、编码冲突和条件表达式错误。点击诊断可定位到图中的分支。图中只要 P2 的条件 `i_req && i_sel == 1` 成立，优先级更高的 P1 就已经命中，因此 P2 永远不会执行。

![FSM Lint 标出被 P1 遮蔽的 P2，并列出两条分支的判断条件](docs/images/fsm-lint.png)

## 生成三段式 Verilog

从当前设计直接生成状态寄存器、组合次态逻辑和时序输出逻辑。支持二进制、独热码、格雷码和自定义编码。状态图与 RTL 分屏显示，点击任一侧的分支即可定位到另一侧。

输出逻辑生成仍处于 Beta。复杂行为会在 `.sv` 文件中保留注释和待补写的分支。

![状态图中的 S0 到 S2 分支和对应的 Verilog 代码同步高亮](docs/images/generate-fsm.png)
