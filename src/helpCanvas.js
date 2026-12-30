export const canvasSections = [
  {
    id: 'canvas',
    icon: 'canvas',
    title: ['States & canvas', '状态与画布'],
    topics: [
      {
        id: 'add-states',
        title: ['Add and connect states', '添加和连接状态'],
        steps: [
          [
            'Click **Add state** on a blank canvas, or double-click empty space. The first state is `S0`. Double-click its name and enter a unique name.',
            '在空白画布上点击 **Add state**，或双击空白处。首个状态是 `S0`。双击状态名，输入不重复的名称。',
          ],
          [
            'Hover over the state and click an arrow on a free side. This inserts the next state immediately after it in the list and connects them.',
            '将鼠标移到状态上，点击空闲方向的箭头。新状态会紧接着插入原状态之后，并自动连线。',
          ],
          [
            'To place a separate state, press `S` and click where you want it. To remove a state and its connections, right-click it and choose **Delete**.',
            '要单独添加状态，按 `S` 后点击放置位置。要删除状态和相关连线，右键点击状态，选择 **Delete**。',
          ],
        ],
        tip: [
          'An incoming or outgoing line hides the arrow on that side. You can still draw another transition from the same connection point.',
          '已有连线的方向会隐藏快捷箭头。你仍可从同一连接点手动画出另一条转移线。',
        ],
      },
      {
        id: 'initial-state',
        title: ['Set the initial state and reset', '设置初始状态与复位条件'],
        steps: [
          [
            "Check the global condition to the left of `S0`. On a new diagram, `G1` sends every state to `S0` when `i_rstn_sync == 1'b0`. Double-click the expression to edit it.",
            "检查 `S0` 左侧的全局条件。新图中的 `G1` 在 `i_rstn_sync == 1'b0` 时使所有状态回到 `S0`。双击表达式即可修改。",
          ],
          [
            'To start elsewhere, select the new state and check **Initial state**. Select the global box and update **Target state** if reset should also go there.',
            '要从其他状态开始，选中该状态并勾选 **Initial state**。如果复位也要跳到这里，请选中全局条件框并修改 **Target state**。',
          ],
        ],
        tip: [
          'Changing the initial state leaves existing transitions in place. If you delete it, the first remaining state becomes the initial state.',
          '更改初始状态会保留原有连线。删除初始状态后，列表中剩余的第一个状态成为初始状态。',
        ],
      },
      {
        id: 'state-order',
        title: ['Reorder and renumber states', '调整状态顺序和编号'],
        steps: [
          [
            'Drag a row under **States** in the right sidebar. To move a state directly to a position, select it and type or choose its **State ID**. The first position is `0`.',
            '在右侧 **States** 列表中拖动一行。也可以选中状态，在 **State ID** 中输入或选择目标位置。首位编号为 `0`。',
          ],
          [
            'For several moves, open **State order**, drag rows or use the arrow buttons, then click **Apply order**. Check **Arrange vertically in this order** to move the boxes too.',
            '要一次调整多行，打开 **State order**，拖动行或使用箭头按钮，点击 **Apply order**。勾选 **Arrange vertically in this order** 可同步纵向排布画布上的状态。',
          ],
          [
            'If an older diagram shows **Renumber** beside **States**, click it to update numeric IDs in the current list order.',
            '旧图的 **States** 旁若显示 **Renumber**，点击它即可按当前列表顺序更新数字编号。',
          ],
        ],
        tip: [
          'IDs and default names follow list order. Custom names and connections stay with the state. Use **State Encoding** → **Custom** to assign hardware codes.',
          '编号和默认名称跟随列表顺序变化，自定义名称和连线仍属于原状态。要指定硬件编码，请使用 **State Encoding** → **Custom**。',
        ],
      },
      {
        id: 'navigation',
        title: ['Find a state and navigate', '查找状态与浏览画布'],
        steps: [
          [
            'Click empty space to return to **Display settings**. Under **States**, click the magnifier, enter an ID or name, then click a result to locate the state.',
            '点击画布空白处回到 **Display settings**。在 **States** 旁点击放大镜，输入编号或名称，点击结果定位状态。',
          ],
          [
            'Hold `Space` and drag to pan. Drag in the minimap to cross a large diagram. Use `Ctrl` and the wheel to zoom, or click the zoom percentage to return to 100%.',
            '按住 `Space` 拖动画布，或在缩略图中拖动以快速浏览大图。按住 `Ctrl` 滚动滚轮可缩放，点击缩放百分比可恢复至 100%。',
          ],
          [
            'Press `F` to fit the diagram into the current window. Use **Enter fullscreen** beside the zoom controls for a larger workspace.',
            '按 `F` 将整张图缩放到当前窗口内。点击缩放控件旁的 **Enter fullscreen** 可进入全屏。',
          ],
        ],
      },
      {
        id: 'display',
        title: ['Adjust shapes, colors and labels', '调整形状、颜色和标签'],
        steps: [
          [
            'Select a state to set **State color** with a swatch or a six-digit hex value. To change several shapes at once, select the states, right-click and choose **Change shape**.',
            '选中状态，在 **State color** 中选择色块或输入六位十六进制色值。要批量改形状，多选状态后右键选择 **Change shape**。',
          ],
          [
            'Click empty space to open **Display settings**. Toggle **Show conditions** and **Show notes** independently. Use **Background** to mask the wire behind condition text, and **Border** to outline it.',
            '点击空白处打开 **Display settings**。分别用 **Show conditions** 和 **Show notes** 控制条件与备注的显示。勾选 **Background** 可遮住文字下方的连线，勾选 **Border** 可给条件加边框。',
          ],
          [
            'Under **Priorities**, choose **Auto** to show ranks on lines when a state has several exits, including global rules. **Always** shows every rank. **Off** also hides the global badges.',
            '在 **Priorities** 下选择 **Auto** 时，状态有多条出路才显示连线优先级，全局条件也计入。**Always** 显示全部优先级，**Off** 同时隐藏全局条件标记。',
          ],
          [
            'To hide the `G1`, `G2` badges above states while keeping ranks on wires, turn off **Show global badges**. The editor remembers your choice in this browser. Changes in a shared view last until you reload.',
            '想保留连线上的优先级，同时隐藏状态框右上角的 `G1`、`G2`，请关闭 **Show global badges**。编辑器会在当前浏览器记住选择。查看分享链接时，设置只在本次查看期间有效。',
          ],
        ],
        tip: [
          'Switch between **Light** and **Dark** on the top bar. Hiding labels or changing the theme leaves the transition logic intact.',
          '在顶部工具栏切换 **Light** 和 **Dark**。隐藏标签或切换主题都不会改变转移逻辑。',
        ],
      },
      {
        id: 'flow',
        title: ['Trace outgoing paths', '追踪状态的转移路径'],
        steps: [
          [
            'Turn on **Flow animation** in **Display settings**. Select one or more states and follow the moving red dots along their outgoing paths, including applicable global transitions.',
            '在 **Display settings** 中开启 **Flow animation**。选中一个或多个状态，沿移动的红点查看各条出边，包括适用的全局转移。',
          ],
          [
            'Select a single state and click a row under **Outgoing transitions** to inspect its condition and destination. Click empty space to clear the selection.',
            '单选一个状态，点击 **Outgoing transitions** 下的条目查看具体条件和目标状态。点击空白处取消选择。',
          ],
        ],
        tip: [
          'The dots trace possible paths. They do not evaluate signal values or simulate clock cycles.',
          '红点用来追踪图中可能的路径，不计算信号值，也不模拟时钟周期。',
        ],
      },
    ],
  },
  {
    id: 'transitions',
    icon: 'transitions',
    title: ['Transitions & routing', '状态转移与布线'],
    topics: [
      {
        id: 'draw-transition',
        title: ['Draw a transition or self-loop', '绘制转移线或自环'],
        steps: [
          [
            'Drag a connection point from one state to another. Or choose **Add transition** (`T`), click the source, then the target. Click the same state twice for a self-loop.',
            '从一个状态的连接点拖到另一个状态。也可以选择 **Add transition**（`T`），依次点击来源和目标。连续点击同一状态可创建自环。',
          ],
          [
            'Double-click the condition to enter an expression. A gray **One Clock** means the branch has no condition. Double-click the exclamation mark to confirm an unconditional transition on the next clock.',
            '双击条件文字输入表达式。灰色 **One Clock** 表示条件留空。如果确实要在下一个时钟无条件跳转，双击旁边的感叹号确认。',
          ],
          [
            'To keep a description on the diagram, select the label and enter the Verilog expression in **RTL condition**. Leave that field blank to use the diagram text in generated code.',
            '若图上需要保留文字描述，选中标签，在 **RTL condition** 中填写 Verilog 表达式。此栏留空时，生成代码会使用图上的条件文字。',
          ],
        ],
        tip: [
          'Put an unconditional branch last. When it wins, lower-priority branches cannot run.',
          '请把无条件分支排在最后，否则优先级更低的分支没有执行机会。',
        ],
      },
      {
        id: 'global-conditions',
        title: ['Share a condition across states', '让多个状态共用一个条件'],
        steps: [
          [
            'Select the states that should respond to a reset or fault. Press `G` or choose **Global condition**, then click the canvas to place the globe box.',
            '选中需要响应复位或故障的状态。按 `G` 或选择 **Global condition**，点击画布放置带地球图标的条件框。',
          ],
          [
            'Enter the condition and choose **Target state**. Press `Enter` to wrap a long expression. The box fits the widest line.',
            '输入条件并选择 **Target state**。长表达式可用 `Enter` 换行，框宽会适应最长的一行。',
          ],
          [
            'Use **Follow target** to make the box move with its target. To follow a different state, choose **Anchored** and set **Anchor to**. Choose **Free** to keep the box in place.',
            '点击 **Follow target** 让条件框跟随目标。要跟随其他状态，选择 **Anchored** 并设置 **Anchor to**。选择 **Free** 可让条件框保持原位。',
          ],
        ],
        tip: [
          'If you add a condition on the dashed line as well, both the box condition and the line condition must be true.',
          '如果还在虚线上填写了条件，则框内条件与线上条件必须同时成立。',
        ],
      },
      {
        id: 'global-sources',
        title: ['Choose which states respond', '选择全局条件的来源状态'],
        steps: [
          [
            'Select the globe box and check **Source states**. For a fixed set, check individual states or hold `Shift` and click them on the canvas. `S2~S5、S8` includes S2 through S5 and S8.',
            '选中全局条件框，查看 **Source states**。需要固定范围时，逐个勾选状态，或按住 `Shift` 点击画布上的状态。`S2~S5、S8` 包含 S2 到 S5 以及 S8。',
          ],
          [
            'Choose **From all states** to include current and future states. For an ordered range, choose **From all following states**. It includes the anchor itself and every state after it in the list. In **Free** mode, each target starts its own range.',
            '勾选 **From all states** 可包含现有及新增状态。选择 **From all following states** 则包含锚定状态本身和列表中排在它之后的所有状态。**Free** 模式下，每个目标分别作为范围起点。',
          ],
          [
            'To switch rules or edit individual sources, uncheck the active rule first. This keeps the current selection and stops automatic updates.',
            '要切换规则或逐个编辑来源，请先取消当前规则。系统会保留此刻的选择，停止自动更新。',
          ],
        ],
        tip: [
          'A condition with no source states stays in the transition table but applies to no state. Check the rule boxes to see whether a range updates when states move.',
          '没有来源的条件仍保留在转移表中，但不影响任何状态。要确认排序后来源是否自动变化，请查看规则复选框。',
        ],
      },
      {
        id: 'priorities',
        title: ['Check which branch wins', '查看和调整转移优先级'],
        steps: [
          [
            'Select a state and read **Outgoing transitions** from the top. Applicable global rules run first in diagram-wide order, starting at `G1`. Local branches then follow that state’s own order, starting at `P1`.',
            '选中状态，从上往下查看 **Outgoing transitions**。先按全图统一的顺序判断适用的全局规则，从 `G1` 开始。之后判断该状态自己的局部分支，从 `P1` 开始。',
          ],
          [
            'Click a transition and change **Transition priority**. The first matching condition wins. A **Global hold** keeps the current state even when a local branch is true.',
            '点击转移线，在 **Transition priority** 中调整顺序。最先满足的条件生效。若命中 **Global hold**，即使局部条件也成立，仍保持当前状态。',
          ],
          [
            'Hover over a `G` number above a state to read the rule. Click the number to jump to its global condition box.',
            '将鼠标悬停在状态上方的 `G` 编号上可查看规则，点击编号可跳到对应的全局条件框。',
          ],
        ],
      },
      {
        id: 'routing',
        title: ['Reconnect and reshape a line', '更换连接点和调整线形'],
        steps: [
          [
            'Click the line to show its handles above the label. Drag either endpoint to reconnect it. Use **Reverse direction** to swap two states.',
            '点击线段，控制点会显示在标签上方。拖动任一端点重新连接。点击 **Reverse direction** 可对调来源状态与目标状态。',
          ],
          [
            'Choose **Start side** or **End side** and adjust the percentage to position a connection point precisely. When you drag a segment into alignment with a port, a ring marks the port.',
            '选择 **Start side** 或 **End side** 并调整百分比，可精确定位连接点。拖动线段与连接点对齐时，连接点会出现圆环提示。',
          ],
          [
            'Right-click the line or label to choose **Straight**, **Polyline** or **Curve**. Pull the midpoint of a straight line to add a bend. Drag a segment or a curve handle to adjust the path.',
            '右键点击线段或标签，选择 **Straight**、**Polyline** 或 **Curve**。拖动直线中点可拉出折线，拖动线段或曲线控制点可调整路径。',
          ],
          [
            'To line up two return paths, drag one vertical segment left or right. A dashed guide appears as you approach the other segment and brightens when it snaps. Drag horizontal segments up or down the same way. You can also align with a junction or the center of a state or global condition. Hold `Alt` to move freely.',
            '要对齐两条回线，左右拖动其中一条的竖段。靠近另一条竖段时会出现虚线，吸附后虚线会变亮。横段则上下拖动。也可对齐航点、状态框或全局条件框的中心线。按住 `Alt` 可自由移动。',
          ],
          [
            'Choose the active **Polyline** or **Curve** again to reset that shape. Choose **Restore automatic routing** to let lines bend and straighten as you move states.',
            '再次选择当前的 **Polyline** 或 **Curve** 可重置该线形。选择 **Restore automatic routing** 后，移动状态时连线会自动转折，在端点对齐且路径畅通时恢复直线。',
          ],
        ],
        tip: [
          'On a shared line, choose the branch at the top of the right-click menu before changing its style or deleting it.',
          '右键点击共用线段时，先在菜单顶部选中目标分支，再改线形或删除。',
        ],
      },
      {
        id: 'labels',
        title: ['Move a condition label', '移动条件标签'],
        steps: [
          [
            'Drag the text along its own branch. For stacked states, the label snaps halfway between the facing edges of the boxes. If a horizontal segment lies at that height, it snaps to the middle of that segment.',
            '沿着分支拖动文字。上下排列时，标签会吸附到两框相对边缘的中间高度。如果这个高度正好有一段横线，则吸附到该横线中点。',
          ],
          [
            'Release at **Center** to keep automatic centering as the boxes move. Hold `Alt` while dragging to bypass snapping.',
            '在 **Center** 提示出现时松手，状态移动后标签仍会自动居中。按住 `Alt` 拖动可跳过吸附。',
          ],
          [
            'To undo a manual placement later, select the label and click **Reset** beside **Label position**.',
            '要恢复自动位置，选中标签，点击 **Label position** 旁的 **Reset**。',
          ],
        ],
      },
      {
        id: 'junctions',
        title: ['Split, merge and anchor paths', '分支、汇合与锚定航点'],
        steps: [
          [
            'Connect several **Auto** or **Polyline** lines to the same port. Drag a split to another state to add a target. Drag a merge to a state or global condition to add a source.',
            '让多条 **Auto** 或 **Polyline** 连线使用同一连接点。将分叉航点拖到其他状态可新增目标，将汇合航点拖到状态或全局条件可新增来源。',
          ],
          [
            'For returns up the left side of a column, connect each left port to the same left port on the destination. Each condition stays beside its source. The shared line moves out to fit the widest condition and clear group borders.',
            '要在一列状态左侧画回线，把各状态的左端接到目标状态的同一个左端口。每个条件与来源状态同高。公共干线会向外移动，为最宽的条件和分组边框留出空间。',
          ],
          [
            'You can position the outer segment of the first return before connecting the others. New branches join it there if space allows. Move a state to change where its branch joins.',
            '可以先拖动第一条回线的外侧直段，再接入其他分支。空间足够时，干线沿用这个位置。移动状态可改变对应分支接入的位置。',
          ],
          [
            'Drag the shared line or any of its junctions to move the whole line. Double-click a junction to restore automatic spacing. Hold `Alt` to skip snapping.',
            '拖动干线或任一航点可整体移动干线。双击航点恢复自动间距，按住 `Alt` 可暂停吸附。',
          ],
          [
            'Click empty space and open **Display settings** → **Junction markers**. Choose **Dot** (default) or **Arrow** to show flow direction. Your browser remembers the choice and exports use it too. In a shared view, use **Display options** to switch until you reload.',
            '点击画布空白处，在 **Display settings** → **Junction markers** 中选择圆点 **Dot**（默认）或方向箭头 **Arrow**。浏览器会记住选择，导出图片也会沿用。分享页可在 **Display options** 中临时切换，刷新后恢复圆点。',
          ],
          [
            'Hold `Shift` and drag a junction onto a state to anchor it at its current position. Release on an alignment guide to anchor it at the new position instead.',
            '按住 `Shift` 将航点拖到状态上，可保持航点当前位置并绑定该状态。在对齐线上松手，则按对齐后的新位置绑定。',
          ],
          [
            'Select a branch to edit **Anchor to** or adjust the offsets from the port. Uncheck **Shared junction** or **Merge junction** to separate the paths.',
            '选中分支可修改 **Anchor to** 或调整相对连接点的偏移。取消勾选 **Shared junction** 或 **Merge junction** 即可拆开共用路径。',
          ],
        ],
      },
    ],
  },
  {
    id: 'layout',
    icon: 'layout',
    title: ['Layout & notes', '排布与备注'],
    topics: [
      {
        id: 'align',
        title: ['Align and distribute boxes', '对齐和等距分布'],
        steps: [
          [
            'Hold `Ctrl` (`⌘` on Mac) and click a state or global condition to set the reference. Keep holding the key and select the other boxes. A double outline marks the reference.',
            '按住 `Ctrl`（Mac 上为 `⌘`），先点击一个状态或全局条件作为基准，再依次点击其他框。双层外框表示对齐基准。',
          ],
          [
            'Right-click a selected box or use **Align** in the sidebar. Choose **Middle** for one row or **Center** for one column. You can also line up the top, bottom, left or right edges.',
            '右键点击选中的框，或使用侧栏中的 **Align**。选择 **Middle** 对齐到同一行，选择 **Center** 对齐到同一列。也可对齐上、下、左、右边缘。',
          ],
          [
            'To equalize gaps, select at least three boxes and choose **Horizontally** or **Vertically** under **Distribute evenly**.',
            '要让间距相等，选中至少三个框，在 **Distribute evenly** 下选择 **Horizontally** 或 **Vertically**。',
          ],
        ],
        tip: [
          'When dragging a box, you can snap to the row of one box and the column of another. Each guide keeps its own reference. Hold `Alt` to move freely.',
          '拖动时可以同时对齐一个框的行和另一个框的列。两条对齐线各自保留基准。按住 `Alt` 可自由移动。',
        ],
      },
      {
        id: 'auto-layout',
        title: ['Arrange a column or the whole diagram', '排布选中的一列或整张图'],
        steps: [
          [
            'Select at least two states. Choose **Auto layout** above **Align** in the sidebar or right-click menu. The selected states form one column in their current top-to-bottom order.',
            '选中至少两个状态，点击侧栏或右键菜单中 **Align** 上方的 **Auto layout**。所选状态会按画布上从上到下的顺序排成一列。',
          ],
          [
            'To keep one state fixed, select it first with `Ctrl` or `⌘`. If you drag a selection box or select a group, the top state stays in place.',
            '要固定某个状态，按住 `Ctrl` 或 `⌘` 先选中它。若通过框选或选中整个分组进行排布，则固定最上方的状态。',
          ],
          [
            'For the whole diagram, use **Vertical layout** on the drawing toolbar. It follows the transitions unless you have set a state order.',
            '要排布整张图，使用绘图工具栏上的 **Vertical layout**。默认沿状态转移关系排布，手动设定状态顺序后按列表顺序排布。',
          ],
        ],
        tip: [
          '**Auto layout** restores the spacing of straight vertical junctions between adjacent selected states. Anchored junctions and deliberate sideways offsets are preserved.',
          '**Auto layout** 会重置相邻选中状态之间竖直航点的间距，保留已绑定的航点和手动设置的横向偏移。',
        ],
      },
      {
        id: 'spacing',
        title: ['Set row spacing and guides', '调整行距和分块辅助线'],
        steps: [
          [
            'Click empty space. In **Display settings**, enter a **Vertical gap** and click **Apply**. New canvases start at 80 px. The up and down quick-add arrows use this setting too.',
            '点击空白处，在 **Display settings** 的 **Vertical gap** 中输入间距并点击 **Apply**。新画布默认为 80 px，上下快捷添加也使用这个间距。',
          ],
          [
            'Set **Block guides** to **Auto** to see horizontal block boundaries while dragging states. Choose **Always** to keep them visible or **Off** to hide them. The default is **Off**.',
            '将 **Block guides** 设为 **Auto**，拖动状态时可看到横向分块线。**Always** 始终显示，**Off** 隐藏，默认是 **Off**。',
          ],
          [
            'A multiline condition between two states gets about 20 px of space above and below it. Shorten it or turn off **Show conditions** to release the extra space. Wrapping a return condition on the left or right leaves the gap unchanged.',
            '两框之间的条件换行时，画布会在文字上下各留约 20 px。缩短条件或关闭 **Show conditions** 可收回多余空间。左侧或右侧回线上的条件换行不会撑大两框间距。',
          ],
        ],
        tip: [
          'A horizontal band of empty space separates blocks. When signals change the height of a block, the columns below it move together.',
          '横向贯通的空白带把状态分成不同区块。显示或隐藏信号导致区块高度变化时，下方各列会一起移动。',
        ],
      },
      {
        id: 'groups',
        title: ['Group states and style the frame', '分组并调整外框样式'],
        steps: [
          [
            'Select two or more states and choose **Group**. Double-click the group title to rename it. Under **Group frame**, set the line style, border color and optional fill.',
            '选择至少两个状态并点击 **Group**。双击分组标题改名，在 **Group frame** 中选择线型、边框颜色及填充色。',
          ],
          [
            'Drag the title, border or empty space inside the frame to move the group. Drag a state directly to move just that state. Choose **Ungroup** to remove the frame and keep the states.',
            '拖动标题、边框或框内空白处可移动整组。直接拖动状态可单独移动它。选择 **Ungroup** 可去掉外框并保留状态。',
          ],
          [
            'To adjust a shared route, drag its junction. Between stacked groups, automatic junctions start half a **Vertical gap** from the frame. The spacing adapts to keep the condition between the frames.',
            '拖动航点可调整共用路径。上下分组间的自动航点默认距外框半个 **Vertical gap**。间距会随航点调整，为转移条件留出框间空间。',
          ],
        ],
        tip: [
          'When a wire runs too close to its group border, the frame expands where space allows. Move the wire away and the extra padding disappears.',
          '连线贴近所属分组的边框时，外框会在空间允许的范围内向外扩展。移开连线后，外框自动收回。',
        ],
      },
      {
        id: 'format-text',
        title: ['Edit and format text in place', '在原位编辑文字和格式'],
        steps: [
          [
            'Double-click a state name, condition, output value, group title or text box. Type to replace the selected text, or click inside it to place the cursor.',
            '双击状态名、条件、输出值、分组标题或文本框。直接输入可替换选中的文字，单击文字内部可定位光标。',
          ],
          [
            'Boxes resize as you type or delete text. In a condition, output value, note or text box, press `Enter` where you want a new line. The longest line sets the width.',
            '输入或删除文字时，画布上的框会随内容伸缩。条件、输出值、备注和文本框只在你按 `Enter` 或粘贴换行符的位置换行，框宽由最长的一行决定。',
          ],
          [
            'Select a phrase and use the **Text** panel for bold, italic, underline, strikethrough, color, subscripts or superscripts. Use **Clear formatting** to remove styling.',
            '选中一段文字，在 **Text** 面板中设置粗体、斜体、下划线、删除线、颜色或上下标。点击 **Clear formatting** 清除格式。',
          ],
          [
            'Click **Done** or click outside to apply. Press `Enter` to finish a name, or `Ctrl + Enter` (`⌘ + Enter` on Mac) to finish multiline text. Press `Esc` to cancel.',
            '点击 **Done** 或点击编辑区外可应用修改。名称用 `Enter` 确认，多行文字用 `Ctrl + Enter`（Mac 上为 `⌘ + Enter`）确认，按 `Esc` 取消。',
          ],
        ],
      },
      {
        id: 'notes',
        title: ['Add state and transition notes', '添加状态和转移备注'],
        steps: [
          [
            'Turn on **Show notes**. Hover over a state or condition label and click the small `+`. Write your note and click **Save note**.',
            '打开 **Show notes**，将鼠标移到状态或条件标签上，点击小 `+`。写下备注并点击 **Save note**。',
          ],
          [
            'Hover to read a saved note, or click the page icon to edit it. The same notes appear in **Transition table** and can be edited there.',
            '悬停可阅读已保存的备注，点击文档图标即可编辑。在 **Transition table** 中也能查看和修改同一份备注。',
          ],
          [
            'To keep a state note visible, select the state and set **Note position** to **Anchored** or **Free**. Choose **Style note** to adjust the box. Switch back to **Hover** to hide the box.',
            '若要常显状态备注，选中状态，将 **Note position** 设为 **Anchored** 或 **Free**。点击 **Style note** 可调整外框。切回 **Hover** 即可恢复悬停显示。',
          ],
        ],
      },
      {
        id: 'text-boxes',
        title: ['Place a title or text box', '放置标题或文本框'],
        steps: [
          [
            'Press `B` or choose **Text box** and click the canvas. Double-click the box to edit it. Notes and text boxes support headings, font sizes, alignment, lists, indentation and code.',
            '按 `B` 或选择 **Text box**，点击画布放置。双击文本框编辑。备注和文本框支持标题、字号、对齐、列表、缩进和代码。',
          ],
          [
            'Set a minimum width with **Text box width** and choose a **Border** style. A new box has a solid border. With **No border**, a temporary dashed outline shows the editing area.',
            '选中文本框，用 **Text box width** 设置最小宽度，用 **Border** 调整边框样式。新文本框默认为实线框。选择 **No border** 后，编辑时会临时显示虚线边界。',
          ],
          [
            'Under **Position**, choose **Anchored** and set **Anchor to** to follow a state. Drag the box to change its offset. Choose **Free** for a fixed title.',
            '在 **Position** 中选择 **Anchored**，用 **Anchor to** 指定要跟随的状态。拖动文本框可调整偏移。固定标题可选 **Free**。',
          ],
        ],
      },
    ],
  },
]
