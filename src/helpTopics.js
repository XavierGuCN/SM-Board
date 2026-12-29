import { canvasSections } from './helpCanvas.js'

// Each pair keeps a task and its translation together. Bold labels match
// the editor in both languages. Keyboard shortcuts stay searchable too.
const start = {
  id: 'start',
  icon: 'start',
  title: ['Get started', '快速上手'],
  topics: [
    {
      id: 'first-design',
      title: ['Build your first state machine', '创建第一个状态机'],
      steps: [
        [
          'Name your canvas and click **Add state**. You’ll see the initial state `S0` and its global reset condition `G1`. Double-click the state name to rename it.',
          '给画布命名，点击 **Add state**。画布上会出现初态 `S0` 和全局复位条件 `G1`。双击状态名即可改名。',
        ],
        [
          'Select `S0` and click the arrow below it. SM Board adds `S1` and connects the two states. Double-click **One Clock** and type the condition that takes you to `S1`.',
          '选中 `S0`，点击下方箭头。SM Board 会新建 `S1` 并连线。双击 **One Clock**，写下进入 `S1` 的条件。',
        ],
        [
          'Click `S0` to trace its outgoing paths. Press `F` to fit the diagram, then choose **Save** to keep a JSON file.',
          '点击 `S0` 查看从它出发的路径。按 `F` 显示全图，点击 **Save** 保存 JSON 文件。',
        ],
      ],
      tip: [
        'Already have a design? Choose **Import project** on the start page or in the menu under the project name.',
        '已有设计时，在起始页或左上角的工程名称菜单中点击 **Import project**。',
      ],
    },
    {
      id: 'start-table',
      title: ['Start with a specification', '从设计文档开始'],
      steps: [
        [
          'Open **Transition table** in the top bar. Add a state and describe what it does in the note below its name.',
          '从顶栏打开 **Transition table**。添加状态，在状态名下方的备注里写明它负责什么。',
        ],
        [
          'Choose **Add outgoing condition**. Select a target or **+ New state**, enter the condition and click **Add**. Close the table to see your diagram.',
          '点击 **Add outgoing condition**，选择目标或 **+ New state**，输入条件后点击 **Add**。关闭表格就能看到状态图。',
        ],
        [
          'Define outputs in **Output signals**. Review **FSM Lint**, then open **Generate FSM code** to trace a condition from the diagram to its RTL.',
          '在 **Output signals** 定义输出，查看 **FSM Lint** 的检查结果。打开 **Generate FSM code**，点击图上的条件即可核对对应的 RTL。',
        ],
      ],
    },
    {
      id: 'workspace',
      title: ['Find your way around', '认识工作区'],
      steps: [
        [
          'Click the project name at the top left to start, rename or import a project. The tabs along the bottom switch canvases within that project.',
          '点击左上角工程名可以新建、重命名和导入工程。使用底部标签切换工程内的画布。',
        ],
        [
          'Select a state, wire or group to see its properties on the right. Click empty space to return to display settings and the state list.',
          '选中状态、连线或分组，在右侧查看属性。点击空白处回到显示设置和状态列表。',
        ],
        [
          'Switch between **Light** and **Dark** in the top bar. Press `?` outside a text field to reopen this guide.',
          '在顶栏选择 **Light** 或 **Dark**。离开文字输入框后按 `?`，可以再次打开帮助。',
        ],
      ],
    },
  ],
}

const tables = {
  id: 'tables',
  icon: 'tables',
  title: ['Transitions & coverage', '转移表与覆盖矩阵'],
  topics: [
    {
      id: 'transition-table',
      title: ['Edit the transition table', '编辑状态转移表'],
      steps: [
        [
          'Choose **Transition table**. Use **Contents** to jump to a state. Global transitions are at the top. Each state lists its outgoing branches in priority order.',
          '打开 **Transition table**，用 **Contents** 目录跳到某个状态。全局转移在表格顶部，每个状态下按优先级列出它的出边。',
        ],
        [
          'Click a name, condition or note to edit it. Click outside the field or choose **Done** to apply the change to the diagram. Click a destination ID to jump to that state.',
          '点击名称、条件或备注进行编辑。点击字段外或 **Done**，修改会同步到画布。点击目标编号可以跳到该状态。',
        ],
        [
          'Drag the handle beside a state to reorder it, or the handle beside a branch to change priority. With the handle focused, use `Alt + ↑` or `Alt + ↓`.',
          '拖动状态旁的手柄调整顺序，拖动条件旁的手柄调整优先级。聚焦手柄后也可以按 `Alt + ↑` 或 `Alt + ↓`。',
        ],
      ],
      tip: [
        'Each state has its own P order. G priorities apply across the entire canvas.',
        'P 优先级在各自的源状态下排序，G 优先级在整张画布上统一排序。',
      ],
    },
    {
      id: 'table-rules',
      title: ['Add or remove branches', '增删转移与状态'],
      steps: [
        [
          'Choose **Add state** for a new row. Use **Add outgoing condition** under a state for a local branch, or **Add global condition** to specify a set of source states.',
          '点击 **Add state** 新增状态。在状态下点击 **Add outgoing condition** 添加本地分支，或用 **Add global condition** 指定一组来源状态。',
        ],
        [
          'Choose **Target state**, write the condition and an optional **Transition note**, then click **Add**. An empty local condition means an unconditional transition on the next clock.',
          '选择 **Target state**，填写条件和可选的 **Transition note**，再点击 **Add**。本地条件留空表示下一拍无条件跳转。',
        ],
        [
          'Use the trash icon on a row to remove it. Deleting a state removes the transitions into and out of it. Click **Undo** to bring them back.',
          '点击行内垃圾桶删除相应条目。删除状态会同时移除它的入边和出边。点击 **Undo** 可以一起恢复。',
        ],
      ],
    },
    {
      id: 'coverage',
      title: ['Check transition coverage', '查看状态转移覆盖矩阵'],
      steps: [
        [
          'Open **Transition coverage**. Read from the source row to the destination column. A green check means at least one transition exists. Blank cells have none. Gray dashes exclude self-loops.',
          '打开 **Transition coverage**，按行找来源，按列找目标。绿底对勾表示至少有一条转移，空白表示没有，灰底横杠表示自环不计入。',
        ],
        [
          'Hover over a cell or tap it to see both state names and the conditions for that pair. Click to dismiss. **No transition** confirms an empty pair.',
          '悬停或轻触单元格，查看两个状态的全名和触发条件。单击收起提示。**No transition** 表示这两个状态之间没有该方向的转移。',
        ],
        [
          'Clear **Include global conditions** to inspect only local paths. Turn it back on to include each global condition for its selected sources.',
          '取消 **Include global conditions** 可仅查看本地转移。重新勾选后，全局条件只计入其适用的来源状态。',
        ],
      ],
      tip: [
        'The matrix shows paths defined by the design. A check does not tell you whether a simulation exercised the path.',
        '矩阵反映设计中定义的转移关系。对勾不能说明仿真是否实际走过这条路径。',
      ],
    },
    {
      id: 'print-table',
      title: ['Search, print or save a PDF', '搜索、打印或保存 PDF'],
      steps: [
        [
          'In **Transition table**, search for a state, condition or phrase in a note. Follow a G badge to see the global rule behind it.',
          '在 **Transition table** 搜索状态、条件或备注片段。点击状态旁的 G 标记查看对应的全局规则。',
        ],
        [
          'Click **Print** for the complete table, even if your search hid some rows. Choose **Save as PDF** in the browser’s print dialog to keep a document.',
          '点击 **Print** 打印完整转移表，搜索隐藏的条目也会包含在内。要保存文档，请在浏览器打印窗口选择“另存为 PDF”。',
        ],
      ],
    },
  ],
}

const outputs = {
  id: 'outputs',
  icon: 'outputs',
  title: ['Output signals', '输出信号与计数器'],
  topics: [
    {
      id: 'add-output',
      title: ['Add signals and counters', '添加输出与计数器'],
      steps: [
        [
          'Open **Output signals** and click **Add signal**. Choose **FSM Output** for a registered output or **FSM Counter** for a counter shared by several states.',
          '打开 **Output signals**，点击 **Add signal**。寄存器输出选 **FSM Output**，多个状态共用的计数器选 **FSM Counter**。',
        ],
        [
          'Enter a signal name, bit width and default or reset value. A counter can also have a synchronous **Reset condition**. Click **Add signal** to return to the table.',
          '填写信号名、位宽和默认值或复位值。计数器还可填写同步复位条件 **Reset condition**。点击 **Add signal** 回到表格。',
        ],
        [
          'Fill in the cells and click **Save changes**. To edit or delete a signal later, click its column or row heading.',
          '逐个填写单元格，点击 **Save changes** 提交。以后可点击信号的行头或列头编辑或删除它。',
        ],
      ],
    },
    {
      id: 'output-actions',
      title: ['Choose what each state does', '指定每个状态的输出行为'],
      steps: [
        [
          'For an output, choose `0`, `1` or **Hold**, or type an expression. A blank value holds the previous value. Double-click a value on the diagram to edit it, even when blank.',
          '普通输出可选 `0`、`1`、**Hold**，也可手写表达式。留空表示保持原值。双击画布上的输出值可以直接编辑，空白值也能双击。',
        ],
        [
          'For a counter, **Increment** adds one per clock, **Reset** loads the reset value and **Hold** keeps the count. **Unused** marks states that do not use the counter. Resets still apply.',
          '计数器的 **Increment** 表示每拍加一，**Reset** 装载复位值，**Hold** 保持计数。**Unused** 表示当前状态不使用这个计数器，复位仍有效。',
        ],
        [
          'For custom behavior, choose **Complex Behav** and describe the intended operation. Complete the commented TODO branch in the generated code.',
          '复杂行为选择 **Complex Behav**，写清要执行的操作。生成代码后，到带有说明的 TODO 分支中补全实现。',
        ],
      ],
    },
    {
      id: 'mark-changes',
      title: ['Read set and keep markers', '区分 set 和 keep'],
      steps: [
        [
          'For a value of 0 or 1, `(keep)` means every incoming path already supplies that value. If any path could supply a different or unknown value, you’ll see `(set)`.',
          '对于 0 和 1，如果所有来路都能保证进入状态时已是该值，就会显示 `(keep)`。只要有一条来路的值不同或不确定，就显示 `(set)`。',
        ],
        [
          'Click empty canvas space. In the right sidebar, turn on **Output signals → Mark Changes** to emphasize only `(set)`, **Reset** and **Complex Behav**. The value backgrounds stay the same.',
          '点击画布空白处，在右侧 **Output signals** 打开 **Mark Changes**。只有 `(set)`、**Reset** 和 **Complex Behav** 的标记会高亮，数值底色保持不变。',
        ],
      ],
      tip: [
        'The initial state also considers the reset value. Part 3 can omit a redundant write and combine states that set the same value.',
        '初态的来路还包括复位值。生成第三段逻辑时，可省去重复赋值，并合并写入同一值的状态。',
      ],
    },
    {
      id: 'filter-signals',
      title: ['Filter, transpose and export CSV', '筛选、切换行列与导出 CSV'],
      steps: [
        [
          'In **Output signals**, choose **Signals in rows** to transpose the default column view. Drag state or signal headers to reorder them, then save changes.',
          '在 **Output signals** 中选择 **Signals in rows**，把默认的每列一个信号切换为每行一个信号。拖动状态或信号的表头可排序，完成后保存修改。',
        ],
        [
          'Choose **Filter signals**, search by name or description and select the signals to review. Click **Export CSV** for just this view and orientation.',
          '点击 **Filter signals**，按名称或描述搜索，勾选要核对的信号。点击 **Export CSV** 按当前筛选和行列方向导出。',
        ],
        [
          'To change which signals appear on every state, use the checkboxes under **Output signals** in the right sidebar. Hiding signals preserves their values.',
          '要调整图上所有状态显示哪些信号，请在右侧 **Output signals** 中勾选。隐藏信号会保留它的取值。',
        ],
      ],
    },
  ],
}

const review = {
  id: 'review',
  icon: 'review',
  title: ['FSM Lint & encoding', 'FSM 检查与状态编码'],
  topics: [
    {
      id: 'lint',
      title: ['Locate a design issue', '定位 FSM Lint 问题'],
      steps: [
        [
          'Click the **FSM Lint** summary at the top right of the canvas. Filter by **Errors**, **Warnings** or **Info**. Drag the top edge of the panel to see more results.',
          '点击画布右上角的 **FSM Lint** 摘要，按 **Errors**、**Warnings** 或 **Info** 筛选。拖动面板上边缘可调整高度。',
        ],
        [
          'Click a result or press `Enter` to locate the state, condition, signal or encoding. Expand the row to see why it was flagged and follow the related items.',
          '点击结果或按 `Enter`，定位到状态、条件、信号或编码。展开该行，查看判断依据，点击关联条目继续追踪。',
        ],
        [
          'Edit the design to run checks again. For an intentional exception, click **Ignore**. Open **Ignored → Restore** to bring the finding back.',
          '修改工程后会重新检查。确认属于设计意图的例外时，可以点击 **Ignore**。在 **Ignored** 下点击 **Restore** 恢复提示。',
        ],
      ],
      tip: [
        'Lint can flag unreachable states, duplicate codes and suspicious expressions. Compile and simulate the generated RTL to verify the design.',
        'Lint 可发现不可达状态、编码冲突和可疑表达式。仍需通过编译和仿真验证生成的 RTL。',
      ],
    },
    {
      id: 'shadow',
      title: ['Resolve priority warnings', '排查优先级遮蔽'],
      steps: [
        [
          'If a branch is fully shadowed, expand the warning. Check the source states and which earlier conditions take every possible match.',
          '如果某个分支被完全遮蔽，展开警告，核对生效的来源状态，以及哪些高优先级条件已经覆盖它的所有命中情况。',
        ],
        [
          'In **Transition table**, move a fallback such as **One Clock** to the end of its list. If a global rule intercepts the transition, narrow its sources or change the condition.',
          '在 **Transition table** 中把 **One Clock** 等兜底分支拖到列表最后。如果全局规则截走了转移，请缩小来源范围或修改条件。',
        ],
      ],
      tip: [
        'A partial G/P overlap is expected and does not trigger an overlap notice. A global rule that fully blocks a local branch still triggers a warning.',
        'G 与 P 部分重叠默认不提示。全局条件完全遮蔽本地分支时仍会报警。',
      ],
    },
    {
      id: 'encoding',
      title: ['Choose a state encoding', '选择状态编码'],
      steps: [
        [
          'Click empty space and open **States → State Encoding** in the sidebar. Search by ID or name and compare the current and proposed codes.',
          '点击画布空白处，在右侧打开 **States → State Encoding**。按编号或名称搜索，对照当前值和待应用的码值。',
        ],
        [
          '**Binary** uses the state number. **One-hot** sets the corresponding bit. **Gray** follows list order so adjacent entries differ by one bit. Click **Apply** after checking the preview.',
          '**Binary** 取状态编号，**One-hot** 置位相应的位。**Gray** 按列表顺序编码，相邻两行只差一位。核对预览后点击 **Apply**。',
        ],
        [
          'To keep codes fixed when reordering, select **Custom**. Set the width and enter a distinct value for every state, including newly added states. Fix missing, duplicate or out-of-range values before generating RTL.',
          '要在重排时保留码值，请选 **Custom**，设置位宽并为每个状态填入不同的值。新增状态也要补齐。生成 RTL 前需解决缺值、重复和越界。',
        ],
      ],
      tip: [
        'If an older file shows a mapping change, **Use old codes** copies its previous list-based values into **Custom**. Review them before applying.',
        '旧工程若出现映射变化，点击 **Use old codes** 可将原来按列表生成的码值填入 **Custom**，核对后再应用。',
      ],
    },
  ],
}

const rtl = {
  id: 'rtl',
  icon: 'rtl',
  title: ['Generate FSM code', '生成 FSM 代码'],
  topics: [
    {
      id: 'conditions-rtl',
      title: ['Turn conditions into RTL', '把条件写入 RTL'],
      steps: [
        [
          'Enter the expression that belongs inside `if (…)`. To keep plain language on the diagram, select the transition or global condition and fill in **RTL condition** in its properties.',
          '直接填写 `if (…)` 括号内的表达式。想在图上保留文字描述时，选中转移或全局条件，在属性里单独填写 **RTL condition**。',
        ],
        [
          'Open **Generate FSM code**. The RTL expression takes precedence. Layout line breaks are joined. A global condition and an additional guard on its wire must both be true.',
          '打开 **Generate FSM code**。生成器优先使用 RTL 表达式，将排版换行合并为一行。全局框与出线同时有条件时，两者都必须满足。',
        ],
        [
          'Check source restrictions. **From all states** uses the expression directly. For **From all following states**, Binary and One-hot use `>=` from the anchor. Gray, Custom and individually selected sources list exact states.',
          '检查来源限制。**From all states** 直接使用条件。**From all following states** 在 Binary 和 One-hot 下用 `>=` 判断起点。Gray、Custom 和手选来源会逐项列出状态。',
        ],
      ],
    },
    {
      id: 'code-preview',
      title: ['Trace the three parts', '对照图和三段式代码'],
      steps: [
        [
          'Click a state, transition or signal in the diagram to find its code. Click a linked line to locate the matching object. Drag the divider to resize the panes or double-click it to reset.',
          '点击图上的状态、转移或信号定位代码。点击有关联的代码行可以反查图中对象。拖动分隔线调整两侧宽度，双击可复位。',
        ],
        [
          'Use **Parameters** to inspect the codes. **Part 1** applies reset and global priorities before loading the next state. **Part 2** computes the next state from each state’s outgoing branches.',
          '用 **Parameters** 核对码值。**Part 1** 先处理复位和全局优先级，再把次态写入现态。**Part 2** 按各状态的出边计算次态。',
        ],
        [
          'Review the registered outputs and counters under **Part 3** (Beta). Find every **Complex Behav** comment and complete its branch in your RTL.',
          '在 **Part 3**（Beta）检查寄存器输出和计数器。找到 **Complex Behav** 对应的说明，在 RTL 中补全各分支。',
        ],
      ],
    },
    {
      id: 'code-export',
      title: ['Set the style and download .sv', '配置代码风格与下载 .sv'],
      steps: [
        [
          'Set **Current state**, **Next state**, **Clock** and **Reset (active low)**. The state names default to `cur_state` and `nxt_state`. On a narrow screen, expand **Signals** to see the fields.',
          '填写 **Current state**、**Next state**、**Clock** 和 **Reset (active low)**。现态与次态变量默认是 `cur_state` 和 `nxt_state`。窄屏下可展开 **Signals**。',
        ],
        [
          'Choose **Indent** for 1–8 spaces per level, initially 2. Toggle **Use begin/end** for single-statement branches.',
          '通过 **Indent** 将每级缩进设为 1–8 个空格，默认 2 个。用 **Use begin/end** 选择是否包裹单语句分支。',
        ],
        [
          'Open the error and warning counts and select an issue to highlight its line. Resolve any `SM-Board-Todo` reminders, then use **Copy code** or **Download .sv**.',
          '展开错误和警告计数，点击诊断高亮对应行。检查 `SM-Board-Todo` 提醒，再点击 **Copy code** 或 **Download .sv**。',
        ],
      ],
      tip: [
        'The download contains the FSM logic for your module. A file marked **Download draft .sv** still needs review. Edit the source fields in SM Board, then reopen the preview.',
        '下载内容为供模块集成的 FSM 逻辑。**Download draft .sv** 表示仍有问题需要核对。请回到 SM Board 修改原始字段，再打开预览。',
      ],
    },
  ],
}

const versions = {
  id: 'versions',
  icon: 'versions',
  title: ['Canvases & versions', '画布与版本'],
  topics: [
    {
      id: 'tabs',
      title: ['Create, duplicate or reorder', '新建、复制与排序'],
      steps: [
        [
          'Click **+** on the bottom bar to put a blank canvas on the left. Names start with `V01` and the date. Right-click an existing tab and choose **Duplicate** to start from its contents.',
          '点击底栏 **+**，在最左侧新建空白画布。名称从 `V01` 加日期开始。想沿用已有内容时，右键点击相应标签，选择 **Duplicate**。',
        ],
        [
          'Double-click the tab name to rename it in place. Press `Enter` to save or `Esc` to cancel. Drag tabs to reorder them.',
          '双击标签原位改名，按 `Enter` 保存，按 `Esc` 取消。拖动标签可以调整顺序。',
        ],
        [
          'Right-click a tab to **Star** or **Delete** it. You can remove the first canvas too. Removing the last one takes you back to the project start page.',
          '右键标签选择 **Star** 星标或 **Delete** 删除。首张画布也能删除。删除最后一张后回到工程起始页。',
        ],
      ],
    },
    {
      id: 'save-version',
      title: ['Keep a milestone or restore it', '保留与恢复里程碑'],
      steps: [
        [
          'Open **Version history** at the bottom right. Enter a name and choose **Save version** before changing the design. Use **Starred only** or change the time order to find it later.',
          '在修改设计前，打开右下角 **Version history**，填写版本名称并点击 **Save version**。之后可以用 **Starred only** 或按时间排序查找。',
        ],
        [
          'Saved versions are editable tabs. A star helps you find a version but leaves it editable. To preserve a baseline, right-click its tab and choose **Duplicate**. Work on the copy.',
          '保存的版本会成为可编辑的页签，星标只便于查找。要保留基线，请右键该页签，点击 **Duplicate**，在副本上继续修改。',
        ],
        [
          'Select the version and check the name next to **Selected version**. Download its JSON, or choose **Restore this version** to bring it into the workspace.',
          '选择版本，核对 **Selected version** 旁的名称。可以下载该版本的 JSON，或点击 **Restore this version** 将它恢复到工作区。',
        ],
      ],
      tip: [
        'To move the project with all its versions to another browser, choose **Back up history**, then **Import project** on the other device.',
        '要在其他设备继续编辑并保留全部版本，请点击 **Back up history**，再到另一台设备上选择 **Import project**。',
      ],
    },
    {
      id: 'behavior-diff',
      title: ['Compare behavior across versions', '比较版本之间的行为差异'],
      steps: [
        [
          'Right-click another tab and choose **Compare**. In **Version history**, check **Base version** and **Compare with**. Swap the two to reverse the direction of the diff.',
          '右键另一张标签，选择 **Compare**。在 **Version history** 核对 **Base version** 和 **Compare with**。交换两边可反向查看差异。',
        ],
        [
          'Use **Changes** to compare fields or **Diagrams** to view both canvases. Click the arrows to step through changes and the change title to locate it in both diagrams.',
          '在 **Changes** 对照字段，或切到 **Diagrams** 并排看图。点击箭头逐项浏览，点击变更标题在两张图上定位。',
        ],
        [
          'In **Diagrams**, choose **Behavior only** to focus on effective sources, branch priority, conditions, codes and outputs. Return to **All changes** to include layout and notes.',
          '在 **Diagrams** 选择 **Behavior only**，只关注生效来源、分支优先级、条件、码值和输出。切回 **All changes** 查看布局和备注等变化。',
        ],
      ],
      tip: [
        'Rewritten expressions may need manual review. Behavior comparison does not prove that two implementations are equivalent.',
        '改写后的表达式可能需要人工核对。行为对比不能证明两个实现逻辑等价。',
      ],
    },
  ],
}

const files = {
  id: 'files',
  icon: 'files',
  title: ['Save & export', '保存与导出'],
  topics: [
    {
      id: 'save-json',
      title: ['Save a project file', '保存工程文件'],
      steps: [
        [
          '**Autosaved in browser** keeps a draft on this device. Click **Save** or press `Ctrl + S` to write the current canvas to a JSON file.',
          '**Autosaved in browser** 表示草稿保存在本机浏览器。点击 **Save** 或按 `Ctrl + S`，把当前画布写入 JSON 文件。',
        ],
        [
          'With file access, **Save** writes back to the single-canvas JSON you opened. An imported history backup stays intact. Switching tabs keeps the same file target. To save a different canvas separately, choose the project menu → **Save as…**.',
          '浏览器有写入权限时，**Save** 会写回打开的单画布 JSON 文件，保留导入的历史备份原件。切换页签后保存目标不变。要把另一张画布单独存档，请点击工程名菜单 → **Save as…**。',
        ],
        [
          'A red dot on **Save** means local edits have not been confirmed on disk. If your browser only downloads copies, check your Downloads folder. The dot can stay on because the browser cannot confirm the download.',
          '**Save** 上的红点表示本地修改尚未确认写入磁盘。如果浏览器只能下载副本，请检查下载目录。由于无法确认下载完成，红点可能继续显示。',
        ],
      ],
      tip: [
        'For all canvases, use **Version history → Back up history**. Save a separate file before clearing browser data or switching devices.',
        '要包含全部画布，请用 **Version history → Back up history**。清除浏览器数据或换设备前，先把文件备份到本地。',
      ],
    },
    {
      id: 'export',
      title: ['Export a diagram or table', '导出图纸与表格'],
      steps: [
        [
          'Choose **Export → State diagram** for a PNG or **Vector diagram** for an SVG that stays sharp when enlarged. Set the theme and visible signals first.',
          '先选好主题以及要显示的信号。点击 **Export → State diagram** 导出 PNG，或选 **Vector diagram** 导出可无损放大的 SVG。',
        ],
        [
          'Use **Export → Output signals** for the full CSV. To export a subset, filter the **Output signals** table first and click **Export CSV** inside it.',
          '用 **Export → Output signals** 导出完整 CSV。只需要部分信号时，先在 **Output signals** 表中筛选，再点击表内的 **Export CSV**。',
        ],
        [
          'For a printable specification use **Transition table → Print**. For RTL use **Generate FSM code → Download .sv**.',
          '打印设计文档用 **Transition table → Print**。导出 RTL 用 **Generate FSM code → Download .sv**。',
        ],
      ],
    },
    {
      id: 'recover',
      title: ['Recover work after a warning', '处理保存异常'],
      steps: [
        [
          'If you see **Unsaved** or **Draft changed elsewhere**, save a separate JSON copy before reloading or closing the tab.',
          '看到 **Unsaved** 或 **Draft changed elsewhere** 时，请先另存当前画布的 JSON，再刷新或关闭标签页。',
        ],
        [
          'Check **Local copies** in the project menu for a recovered copy. For a previous milestone, open **Version history**. Use **Import project** to reopen a saved file or history backup.',
          '在工程名菜单的 **Local copies** 中查找恢复的副本，或到 **Version history** 查找已保存的版本。已有文件或历史备份可用 **Import project** 重新打开。',
        ],
      ],
    },
  ],
}

const share = {
  id: 'share',
  icon: 'share',
  title: ['Sharing & cloud', '分享与云端工程'],
  topics: [
    {
      id: 'share-link',
      title: ['Share a read-only snapshot', '分享只读快照'],
      steps: [
        [
          'On the website, open the canvas you want to share. Choose **Share** and set **Expires in** to 1, 7, 30 or 90 days. The default is 30 days.',
          '在网站上打开要分享的画布，点击 **Share**。在 **Expires in** 中选 1、7、30 或 90 天，默认 30 天。',
        ],
        [
          'Check hidden signals and notes before sending. Click **Create link**, complete verification if prompted and choose **Copy link**.',
          '发送前检查隐藏信号和备注。点击 **Create link**，按提示完成验证后选择 **Copy link**。',
        ],
      ],
      tip: [
        'Anyone with the link can view and copy the entire current design, including hidden signals and notes. Other canvases and version history stay private.',
        '持有链接的人都能查看和复制当前画布的全部设计，包括隐藏信号和备注。其他画布和版本历史不会一起分享。',
      ],
    },
    {
      id: 'update-share',
      title: ['Update, renew or revoke a link', '更新、续期与撤销链接'],
      steps: [
        [
          'In the browser that created the link, select the canvas you want to publish, then open **Share**. Check **Last updated** and **Time remaining**. All tabs in this project use one link. **Update shared project** replaces its contents with the selected canvas.',
          '在创建链接的浏览器中选好要发布的画布，再打开 **Share**，查看 **Last updated** 和 **Time remaining**。同一工程的画布共用一个链接。点击 **Update shared project** 后，链接内容会替换为当前画布。',
        ],
        [
          'The link stays the same. Recipients can refresh to see the update. To extend access, select a longer period under **Renew from today** and click **Renew**.',
          '原链接保持不变。接收者刷新即可看到更新。要延长有效期，在 **Renew from today** 选择更长的期限，点击 **Renew**。',
        ],
        [
          'Use **Revoke link** to stop further access. Copies already made remain with their owners.',
          '点击 **Revoke link** 可阻止后续访问。接收者已经创建的副本仍由对方保留。',
        ],
      ],
      tip: [
        'Local saves and Cloud Sync leave the shared snapshot unchanged. Clearing browser data can remove your ability to manage the link.',
        '本地保存和云端同步都不会更新分享快照。清除浏览器数据可能导致你失去链接管理权限。',
      ],
    },
    {
      id: 'copy',
      title: ['Review a link or edit a copy', '查看分享或编辑副本'],
      steps: [
        [
          'Open the link without signing in. In **View only**, click states and wires to inspect them. Search states, adjust display options or open any of the three tables.',
          '无需登录即可打开链接。在 **View only** 下点击状态和连线查看属性，也能搜索状态、调整显示选项或查看三张表。',
        ],
        [
          'Click **Edit a copy** for your own independent local project. Reopen it from **Local copies** in the project menu. The original and your existing draft stay intact.',
          '点击 **Edit a copy** 创建独立的本地工程，以后可在工程名菜单的 **Local copies** 中找回。原分享和你已有的草稿都会保留。',
        ],
      ],
    },
    {
      id: 'accounts',
      title: ['Use a private account', '使用私有账号'],
      steps: [
        [
          'Drawing and reviewing shared links require no account. For private storage, ask your administrator for an account and sign-in instructions. Enter your **Username** and **Password** and click **Sign in**.',
          '绘图、打开分享链接都无需登录。要使用私有存储，请向管理员申请账号和登录指引。在登录界面输入 **Username** 和 **Password**，点击 **Sign in**。',
        ],
        [
          'On a trusted device, your session can last up to 30 days. Choose **My Projects → Sign out** before leaving a shared device. Local drafts stay in that browser.',
          '在可信设备上，登录状态最长可保留 30 天。离开共用设备前，请选择 **My Projects → Sign out**。本地草稿仍会留在该浏览器中。',
        ],
        [
          'Administrators can open **My Projects → Manage accounts**. Choose **Create account**, enter the username and password, then repeat the password. Use **Reset password** for a lost password or **Disable** to suspend access without deleting projects.',
          '管理员可以在 **My Projects → Manage accounts** 选择 **Create account**，填写用户名并输入两次密码。忘记密码时用 **Reset password**，需要暂停访问时用 **Disable**，用户的工程会保留。',
        ],
      ],
    },
    {
      id: 'cloud',
      title: ['Save to a private library', '使用私有云端工程库'],
      steps: [
        [
          'Once signed in, choose **Save to Cloud** to upload the local project and all versions once. To sync later edits, choose **Cloud Sync → Enable sync**.',
          '登录后，单次上传本地工程和全部版本用 **Save to Cloud**。要自动同步后续编辑，选择 **Cloud Sync → Enable sync**。',
        ],
        [
          'Opening an item from **My Projects** enables sync by default. Wait for **Syncing…** to change to **Saved to cloud**. Cloud projects use this status in place of the red file indicator.',
          '从 **My Projects** 打开的工程默认开启同步。等待 **Syncing…** 变为 **Saved to cloud**。云端工程用此状态显示进度，Save 按钮不显示红点。',
        ],
        [
          'If sync pauses on a conflict, choose **Save to Cloud** and keep a separate copy or open the latest version. In **My Projects**, use **More actions** to rename, duplicate, download or move to **Trash**. Click **Restore** there to recover a project.',
          '冲突导致同步暂停时，点击 **Save to Cloud**，保留独立副本或打开最新版本。**My Projects** 中的 **More actions** 提供改名、复制、下载或移入 **Trash**，在回收站点击 **Restore** 可以恢复。',
        ],
      ],
      tip: [
        '**Save** still writes a local JSON. Turning off **Cloud Sync** returns to manual cloud saves.',
        '**Save** 仍用于保存本地 JSON。关闭 **Cloud Sync** 后改为手动保存到云端。',
      ],
    },
  ],
}

const keys = {
  id: 'keys',
  icon: 'keys',
  title: ['Keyboard & mouse', '键盘与鼠标'],
  topics: [
    {
      id: 'tools',
      title: ['Drawing tools', '绘图工具'],
      keys: [
        ['Select / Pan', '选择 / 平移', 'V / H'],
        ['Add state / Add transition', '添加状态 / 添加转移', 'S / T'],
        ['Text box / Global condition', '文本框 / 全局条件', 'B / G'],
        ['Select all states', '选中全部状态', 'Ctrl + A'],
        ['Group / Ungroup', '分组 / 取消分组', 'Ctrl + G / Ctrl + Shift + G'],
        ['Delete selection', '删除选中对象', 'Delete'],
        ['Cancel or clear selection', '取消操作或清除选择', 'Esc'],
      ],
      tip: [
        'On Mac, use `⌘` in place of `Ctrl` for editing and saving. Leave text fields before using drawing shortcuts.',
        'Mac 上的编辑和保存快捷键用 `⌘` 代替 `Ctrl`。使用绘图快捷键前请先退出文字编辑。',
      ],
    },
    {
      id: 'gestures',
      title: ['Move around the canvas', '画布操作'],
      keys: [
        ['Fit to view', '显示全图', 'F'],
        ['Zoom in / out', '放大 / 缩小', '+ / −'],
        ['Zoom at the pointer', '以指针为中心缩放', 'Ctrl + wheel', 'Ctrl + 滚轮'],
        ['Pan', '临时平移', 'Space + drag', '空格 + 拖动'],
        ['Scroll horizontally', '横向滚动', 'Shift + wheel', 'Shift + 滚轮'],
        ['Add to selection', '追加选择', 'Ctrl + click', 'Ctrl + 点击'],
        ['Bypass snapping', '暂时关闭吸附', 'Alt + drag', 'Alt + 拖动'],
      ],
    },
    {
      id: 'shortcuts',
      title: ['Editing and saving', '编辑与保存'],
      keys: [
        ['Undo / Redo', '撤销 / 重做', 'Ctrl + Z / Ctrl + Shift + Z'],
        ['Finish multiline text', '完成多行编辑', 'Ctrl + Enter'],
        ['Save JSON', '保存 JSON', 'Ctrl + S'],
        ['Save as…', '另存为', 'Ctrl + Shift + S'],
        ['Open Help', '打开帮助', '?'],
      ],
    },
  ],
}

export const sections = [start, ...canvasSections, tables, outputs, review, rtl, versions, files, share, keys]
