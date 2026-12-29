# SM Board

[在线编辑器](https://sm-board.xaviergu-cn.workers.dev/) · [English](README.en.md) · [需求规格](docs/requirements.md)

SM Board 是面向数字 IC 设计的有限状态机（FSM）编辑器，在浏览器中运行。

状态转移表既是设计文档，也是生成 RTL 的输入。在表里交换两条分支的优先级，图上的 `P1`、`P2` 和生成代码里的 `if`、`else if` 顺序会一起改变。也可以直接在图上改，转移表同步更新。

[![SM Board 编辑器，S0 的三个分支在 S7 汇合，G1 定义公共返回条件](docs/images/diagram.png)](https://sm-board.xaviergu-cn.workers.dev/)

## 功能

- **状态图**　条件换行时自动调整状态间距。多条连线共用端点时自动布置分叉或汇合航点。复位、故障处理等公共转移可以指定适用的状态。
- **输出与计数器**　按状态配置输出值和计数器动作。对常量输出，编辑器根据所有可能的前驱值标记写入 `(set)` 或保持 `(keep)`。
- **Transition Coverage**　按源状态和目标状态列出直接转移及触发条件，默认计入全局条件。矩阵反映设计中定义的路径，仿真覆盖率需另行统计。
- **FSM Lint**　检查不可达状态、优先级遮蔽、编码冲突和条件表达式，诊断结果可定位到图中。
- **Verilog 生成**　支持二进制、独热码、格雷码和自定义编码。分屏对照状态图和三段式 RTL，可下载 `.sv` 片段。输出逻辑仍处于 Beta，复杂行为保留注释，需手工补写。
- **版本管理**　复制画布、给版本加星、并排对比两版状态图。`Behavior only` 只显示可能改变硬件行为的修改，忽略位置、颜色和普通备注的变化。

## 截图

| 状态转移表 | 输出信号与计数器 |
| --- | --- |
| ![S0 的三条出边、优先级与设计说明](docs/images/transition-table.png) | ![各状态的输出赋值与计数器动作](docs/images/output-signals.png) |
| **Transition Coverage** | **FSM Lint** |
| ![S7 到 S0 的全局条件和局部条件](docs/images/transition-coverage.png) | ![P1 完全遮蔽 P2 的诊断依据](docs/images/fsm-lint.png) |
| **RTL 预览** | **行为差异** |
| ![S0 到 S2 的分支及对应的 Verilog 语句](docs/images/generate-fsm.png) | ![两个版本中发生变化的输出值和转移条件](docs/images/behavior-diff.png) |

编辑器无需登录。工程可保存为本地 JSON 文件，也可通过只读链接分享当前画布的快照。快照包含隐藏信号和备注。

按 `?` 打开中英文帮助。
