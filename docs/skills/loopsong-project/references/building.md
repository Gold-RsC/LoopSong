# 仿真搭建

> 对应规范第 8.1–8.8 节：tickRate、开环 / 闭环、级联、功率级、constexpr、可读性与组件化、布局规则、完整闭环示例。

## 8. 仿真搭建方法

### 8.1 选 tickRate

- 电力电子 / 50 Hz 交流：`20000`（`dt=50 µs`）是默认值；开关级平均模型可继续使用。
- 机械 / 温度 / 电机外环：`1000`–`5000` 通常足够。
- `tickRate` 越高越精确但越慢；典型 100 块场景可达到 20k tick/s 以上。
- **运行模式默认使用 `"realtime"`**：用户通常希望在浏览器里以真实时间观察波形和调参，`"realtime"` 是默认且推荐的选择。
- 只有用户明确要求“尽快”“离线批量运行”或“性能测试”时，才使用 `"mode": "max"`；不要自行把默认模式改成 `"max"`。命令行 `npm run sim` 会自行按 `max` 运行，不需要因此把工程文件改成 `max`。

### 8.2 开环

信号源 → 增益 / 对象 → 示波器。先把输出调到期望的静态值，再接控制器。

### 8.3 闭环

```text
参考源 → 控制器(r,y) → 对象 → 输出
                 ↑__________反馈________|
```

- 需要把控制器或控制环作为控制分组展示时，把它封装为组件并开启工程扁平模式（`flatMode: true`），无需为分组单独写元数据。

- 控制器组件自带误差求和，接 `r` 与 `y` 即可，不要在外面重复相减。
- 如果使用自定义控制器，用 `sum` 的 `signs: [1, -1, 0, 0]` 计算误差，再进入控制器。
- 数据 / bool 反馈环直接连线即可：引擎自动把成环的回边作为上一 tick 快照读取，不会产生代数环；**不要为了“断开反馈环”而额外插入 `unitDelay`**，否则会多出一拍相位滞后。只有算法确实需要一拍延迟（例如测量延迟一拍、保存上一拍误差）时才显式使用 `unitDelay`。

### 8.4 级联 / 离散控制

- 外环输出作为内环参考。
- 需要固定采样周期时，用 `triggerClock`（或组件 `data_ready` 输出 / 函数 `dataReady()` 方法的 trigger 输出）接组件 / 元件的 `__trigger`，让整个控制子系统按触发执行；需要同一触发作用域内多个节点同 tick 顺序执行且共享门控 / 冻结时，用 `A.__done → B.__trigger` 串链。如果只需要纯排序、不希望进入触发作用域或传播冻结（例如同一个函数对象实例的多个根作用域调用），改用顺序连线 `orderEdges`（见 §8.9）。
- 调参或验证中间量时，可在关键信号（如 `v_out`、误差、占空比）上并联数显笔 `probe`，直接读取实时值与最小 / 最大 / 平均 / RMS；数显笔高阻只读，不影响控制环或数据流。
- 触发信号为 `>= 0.5` 时有效；周期脉冲由 `triggerClock` 产生，单 tick 边沿脉冲由 `triggerOut(mode="rising")` 产生，启动脉冲由 `triggerStart` 产生。
- **测量类函数对象按 template 语义读取**：`sin-analyzer` / `power-meter` 的 `update` 为 `void`、没有输出端口；`goertzel` / `thd` / `dc-meter` 的 `update` 只返回 `magnitude` / `thd` / `average`，`spwm` 的 `update` 只返回 `duty`。其余 `out.*` 字段（如 `rms`、`freq`、`locked`、`fundamental`、`ripple`）用同 `moduleId` + `instanceId` 的 getter 节点读取：`triggerClock.trig → update.__trigger`，`update.__done → dataReady.__trigger`，`dataReady.data_ready → getter.__trigger`，getter 只在就绪时刷新、其余 tick 冻结保持；下游只在数据就绪时执行时继续 `getter.__done → 下游.__trigger`。没有 `dataReady()` 的模块（`sogi`、`spll`、`protect`、`droop`）在 `update` 接入 `__trigger` 后用 `update.__done → getter.__trigger` 同 tick 读取，或让 getter 在根作用域每 tick 读取最新状态。

### 8.5 功率级

- 功率级直接封装为函数对象：标准功率级使用内置函数模块（`builtin.module.half-bridge-buck` / `builtin.module.half-bridge-boost` / `builtin.module.four-switch-buck-boost` / `builtin.module.full-bridge-inverter`），`update(d, vin)` 输出 `v_out` / `i_L` / `i_in` 等，一个 `functionCall` 节点即完整功率级；自定义拓扑写成 `functionModules` 自定义函数对象，L / C / R / fsw / dead_time / 初值等放 `functionInstances.initArgs`，不要在顶层拆成基础元件堆。只有用户明确要求展示器件级内部图时才把功率级封装为组件。
- Buck / Boost / Buck-Boost：`d` 为占空比，`vin` 为输入电压；`v_out` 为电容电压。
- 全桥单相逆变：`d=0.5` 为零输出；`d` 偏离 0.5 产生桥臂电压。
- 先给 `iL0` / `vout0` 合理初值，避免启动冲击。
- 空载用 `no_load=true`；不要用极大 `R` 或 `R=0`。
- 死区由 `dead_time`（µs）与 `fsw` 折算；`fsw` 不生成纹波。

### 8.6 常数与 constexpr

- 常量源（`constant`）自动按 constexpr 折叠，不需要手动处理。
- 其他块只有在输入全是常数时才建议标记 constexpr；普通仿真不需要标记。
- 时钟、积分器、延迟、滤波器、控制器不要标记 constexpr。
- 顺序连线允许以 constexpr 节点为端点：`constexpr ↔ constexpr` 控制常量阶段求值先后；`constexpr → 普通调度节点` 天然满足（冗余提醒）；`普通调度节点 → 已折叠 constexpr` 报错；仅标记但未被实际折叠的节点按普通调度节点处理。严判同时检查 constexpr 阶段与逐拍调度阶段的唯一性。

### 8.7 可读性、解耦与组件化

- **充分利用库函数（可读性与性能）**：内置算法、滤波器、测量、控制器与标准功率级在能力等价时一律使用 `functionCall` + `builtin.module.*`，一个语义化调用节点代替几十上百个内部块；节点 `name` 写清用途（如“电压外环 PI · 更新”），多实例用 `instanceId` 区分，初始化参数写 `functionInstances.initArgs`。不要把内置算法展开成基础块，也不要为了“看内部”复制一份组件内部图。模板算法均已内置为函数对象：`lpf`、`notch`、`sliding`、`kalman`、`harmonic`、`goertzel`、`thd`、`sogi`、`spll`、`sin-analyzer`、`power-meter`、`dc-meter`、`mppt`、`spwm`、`p`、`pi`、`pd`、`pid`、`pr`、`qpr`、`protect`、`cv-cc`、`droop` 与四种功率级（详见 `functions.md` 目录）。
- **功率级直接封装为函数对象**：功率级优先直接使用内置功率级函数模块（`builtin.module.half-bridge-buck` / `half-bridge-boost` / `four-switch-buck-boost` / `full-bridge-inverter`）；非标准功率级（自定义拓扑 / 器件模型）优先写成自定义函数对象放入 `functionModules`：`init` 接收 L / C / R / fsw / dead_time / 初值等参数，普通方法 `update(d, vin)` 返回 `v_out` / `i_L` / `i_in` 等，getter 暴露 `v_out` / `i_L` / `i_load` / `loss` 等内部状态；画布上保持单个 `functionCall` 节点，不在顶层展开功率器件。
- **其他部分适当组件化包装解耦**：把相对独立的子系统封装为组件，例如控制环组合（外环 / 内环、误差 + 限幅等）、调制 / 模式切换、保护 / 均流、测量调理、多步骤逻辑；组件端口语义化（控制器 `r` / `y` / `out`，功率接口 `d` / `vin` / `v_out` / `i_L` 等），明确参数与职责边界，可嵌套；简单的单个函数调用或单个块不需要再包一层空壳组件。建议（非强制阈值）：顶层块数尽量不超过 12、闭环子系统不超过 2。
- **组件扁平模式展示分组**：需要在一张画布里看到各组件的边界与内部结构时，开启工程扁平模式（工程设置「扁平模式」/ 工程 JSON 顶层 `"flatMode": true`）：所有组件实例以类似分组的轻量虚线框展开，框内是真实可交互的内部节点、端口、参数与连线。组件框本身就是分组区域，工程 JSON 不包含独立的 `groups` / `group` / `role` / 注释配置；关键信号可写 `signals` 别名。
- 无论是否封装 / 函数化，都必须保证触发作用域、反馈延迟、信号类型等仿真语义正确。

#### 8.7.1 组件扁平模式（工程设置 / 顶层 `flatMode: true`）

- 扁平模式是工程级开关（工程设置 → 扁平模式，对应工程 JSON 顶层 `flatMode: true`，缺省关闭）；开启后画布上所有组件实例以类似分组的轻量虚线框展开，直接显示真实可交互的内部节点、端口、参数与连线：可选中内部块并在属性面板编辑，可拖动调整内部布局，可在内部端口间连线。
- 扁平模式仍是真实组件实例：外部连线连接组件端口；参数、`inputValues`、`$param` 绑定、`__trigger` / `__done` 语义不变；支持组件嵌套（嵌套组件递归展开，内部块与嵌套组件参数绑定逐层解析）。
- 组件分组（如控制环组合、模式切换、保护 / 均流、测量调理）通过“封装为组件 + 开启扁平模式”实现：组件边界即分组边界，框内直接显示该组件的完整内部结构；功率级优先保持为函数调用节点，不需要为展示而拆成组件。工程 JSON 中分组信息只由组件定义与 `flatMode` 表达，不包含独立的 `groups` 元数据或组件级 `presentation` 字段。
- 开启扁平模式时组件框不得与其它元件或其它扁平模式组件框重叠；框内节点按真实高度估算排布，不遮挡其他元素。

#### 8.7.2 节点布局硬性规则

- 每个块都必须有确定的 `position`；元件、组件、函数实例和组件内部块的坐标都随工程 JSON 保存 / 恢复。
- 同一张图内节点不得重叠；节点边缘间距不小于 16px。布局审计与自动布局按节点实际占用尺寸计算（宽 196px；高度按端口行、参数行、探针读数区与扁平模式组件展开框估算），而不是固定 180px 或按中心点估算，避免高度较大的元件 / 组件与相邻元素互相遮挡。
- 画布自动布局（按钮 / `Ctrl+Shift+L`）：非扁平模式下只有一个「自动布局」按钮——选中单个组件实例时只排布该组件定义的内部节点，不移动当前画布的其他元件；未选中组件时排布当前画布 / 当前组件编辑图的全部节点。开启扁平模式后拆成两个按钮：「全体自动布局」（`Ctrl+Shift+L`）从各自定义组件内部自底向上递归排布到最外层顶层画布；「选中自动布局」只排布当前选中的单个组件实例内部，不移动其它节点（未选中组件时禁用）。组件编辑器在扁平模式下同样提供这两个按钮。
- 信号流从左到右；反馈线可以回到左侧。组件输入接口应在内部图左侧，输出接口应在右侧。
- 连线由画布自动路由；生成工程时只需保证节点按列排布并留出走线通道，不需要在工程 JSON 中描述走线路径。
- **导线之间的交叉 / 重合不算违规**：不要为了消除导线交叉或重合而强行改拓扑、拉长走线或把画布铺得过大；优先保证元件不重叠、流向可辨认。
- **生成 / 修改工程后必须先自动布局，再做布局审计**（AI 生成或手工调整节点坐标后都执行）：

  ```bash
  npm run sim -- check autolayout -p <工程.json> --write --quiet
  npm run sim -- check layout -p <工程.json> --quiet
  ```

  `check autolayout` 会自底向上自动排布顶层与各组件定义的节点坐标（含扁平模式组件框与嵌套组件留白），`--write` 原地写回、`--out <文件>` 写到新文件、不指定时把布局后的工程 JSON 打印到标准输出。`check layout` 返回 0 表示布局检查通过；返回 1 表示存在重叠、间距过小、组件接口方向错误或扁平组件框重叠。该命令离线检查节点矩形（含扁平组件框），不检查屏幕上的导线路径。

- **修改已有工程后必须检查空引脚**（删除 / 替换 / 改线后尤其容易留下残块或悬空端口）：

  ```bash
  npm run sim -- check pins -p <工程.json> --json pins.json --quiet
  ```

  `check pins` 检查工程顶层与自定义组件内部的未连接输入和未使用输出：必需输入未连接且无 `inputValues` 为错误（返回 1），可选输入未连接、输出未使用为提醒；已用 `inputValues` 设常数的输入、系统端口 `__trigger` / `__done`、组件外部接口自动端口、示波器可选通道与内置组件内部图不报告。修改后必须修复错误；提醒项逐项确认是遗漏还是有意保留（例如功率级多路观测输出），不要为了消除提醒盲目短接未使用输出。

### 8.8 完整闭环示例

下面工程使用内置 PI 函数对象（`functionCall`）与一个增益对象，无需组件定义：

```json
{
  "version": 1,
  "meta": {
    "name": "AI PI 闭环示例",
    "createdAt": "2026-12-14T00:00:00.000Z",
    "updatedAt": "2026-12-14T00:00:00.000Z"
  },
  "global": { "tickRate": 20000, "mode": "realtime" },
  "blocks": [
    {
      "id": "ref",
      "type": "function",
      "name": "阶跃参考",
      "position": { "x": 60, "y": 160 },
      "params": {
        "waveform": "step",
        "amplitude": 1,
        "frequency": 50,
        "phase": 0,
        "offset": 0,
        "duty": 0.5,
        "startTime": 0,
        "softStart": 0,
        "noiseSeed": 1
      }
    },
    {
      "id": "pi",
      "type": "functionCall",
      "name": "PI 控制器 · 更新",
      "position": { "x": 320, "y": 160 },
      "params": {
        "moduleId": "builtin.module.pi",
        "method": "update",
        "instanceId": "loop"
      }
    },
    {
      "id": "plant",
      "type": "gain",
      "name": "被控增益对象",
      "position": { "x": 580, "y": 160 },
      "params": { "k": 2 }
    },
    {
      "id": "scope",
      "type": "scope",
      "name": "示波器",
      "position": { "x": 840, "y": 160 },
      "params": {
        "bufferSize": 100000,
        "timeWindow": 0.5,
        "triggerMode": "auto",
        "triggerEdge": "rising",
        "triggerLevel": 0.5,
        "triggerSource": "",
        "triggerHoldoff": 0,
        "triggerPreFraction": 0.3
      }
    }
  ],
  "connections": [
    {
      "id": "c1",
      "from": { "blockId": "ref", "port": "y" },
      "to": { "blockId": "pi", "port": "target" }
    },
    {
      "id": "c2",
      "from": { "blockId": "plant", "port": "y" },
      "to": { "blockId": "pi", "port": "now" }
    },
    {
      "id": "c3",
      "from": { "blockId": "pi", "port": "out" },
      "to": { "blockId": "plant", "port": "u" }
    },
    {
      "id": "c4",
      "from": { "blockId": "plant", "port": "y" },
      "to": { "blockId": "scope", "port": "ch1" }
    },
    {
      "id": "c5",
      "from": { "blockId": "ref", "port": "y" },
      "to": { "blockId": "scope", "port": "ch2" }
    }
  ],
  "components": [],
  "functionInstances": [
    {
      "id": "loop",
      "moduleId": "builtin.module.pi",
      "initArgs": { "kp": 2, "ki": 40, "out_min": -12, "out_max": 12, "initial_output": 0 }
    }
  ]
}
```

### 8.9 执行顺序、顺序连线与严判 / 松判

- **先判断是否需要顺序连线**：引擎默认按数据、触发作用域和组件展开依赖做确定性拓扑排序。如果已经存在 `A → … → B` 的依赖路径（数据线、触发门控 / `__done → __trigger`、组件展开顺序或已有 `orderEdges`），不需要再加顺序连线，引擎自然保证 A 先于 B；没有任何语义先后要求的独立节点也沿用默认拓扑序即可，不要给所有独立节点两两加线。
- **只在必要处补最少量 `orderEdges`**：两个节点没有既有依赖路径，但业务语义要求同一 tick 内严格先 A 后 B 时（典型：同一个函数对象实例 #shared 的 `bump` / `update` 与 `peek` / getter 共享内部状态；两个无输入 / 有副作用调用必须排序），才在顶层（或组件定义内部）添加：

  ```json
  { "orderEdges": [{ "id": "ord_bump_peek", "from": "bump", "to": "peek" }] }
  ```

  一条边只表达 `from` 先于 `to`；链式 / 扇出 / 汇入均可由最少量边组合。已有依赖路径时再加会得到 `order-redundant` warning，应删除冗余边；若已有反向路径则会成环报错。
- **与触发链的区别**：
  - `A.__done → B.__trigger`：触发作用域 / 门控链，占用 B 的 `__trigger`，B 获得 `__done`，A 冻结时 B 也冻结；必须 A 接入 `__trigger` 才有 `__done`。
  - `orderEdges`：纯调度排序，不占端口、不产生 `__done`、不进入触发作用域、不传播冻结；A 被冻结跳过时 B 仍按自己的根作用域 / 触发源执行。**不要用 `__done → __trigger` 充当纯排序线，也不要为了排序破坏触发作用域。**
- **端点与边界**：同一张图内的所有节点（普通元件、`functionCall`（含 getter）、组件实例、`scope`、`probe`、组件接口 / 参数块）都可作为端点；组件实例作为端点时按复合节点展开，其内部全部块整体先于 / 后于对端节点（触发完成节点也排在内部块之后）。首版不支持跨组件边界排序（顶层 `orderEdges` 不能连到组件内部块，需在组件定义内部图添加）；组件定义内部图可写自己的 `orderEdges`（展开时递归生效）。含顺序边的任何环都非法；纯数据 / bool 反馈环仍按原规则自动延迟一拍。
- **constexpr 阶段**：`constexpr ↔ constexpr` 允许，用于确定常量求值先后；`constexpr → 调度节点` 天然满足（冗余提醒，不阻断）；`调度节点 → 已折叠 constexpr` 错误；仅标记未折叠按逐拍调度节点处理。
- **松判 vs 严判（工程顶层 `orderPolicy`）**：
  - `"loose"`（默认，松判）：只做顺序约束结构校验，不要求唯一拓扑序，保留建模自由度；
  - `"strict"`（严判）：工程顶层图与每个组件定义图分别按 constexpr 阶段、逐拍调度阶段对图内全部节点（含组件实例、观测 / 接口块）做 Kahn 拓扑序唯一性检查；任何阶段出现 >1 个零入度候选节点都会报 `order-ambiguous` 错误（附候选节点），阻止校验 / 编译 / 运行。修复方法是补最少量 `orderEdges` 或调整依赖；**AI 不得擅自把用户工程的 `strict` 改成 `loose`**，确实无法在 v1 内消除歧义（例如跨组件边界）时报告原因由用户决定。
  - 组件实例在父图中作为复合节点参与唯一性检查；组件内部图独立检查。松判与严判只影响校验严格程度，不改变引擎执行语义。
- **自检命令**：

  ```bash
  npm run sim -- check order -p <工程.json> --json order.json --quiet
  npm run sim -- check order -p <工程.json> --policy strict --json order.json --quiet
  npm run sim -- check validate -p <工程.json> --json validate.json --quiet
  ```

  严判工程交付前必须让 `check order --policy strict` 与 `check validate` 均返回 0（`check validate` 会按工程 `orderPolicy` 把严判歧义计入 error）；`check autolayout --write` 会保留 `orderPolicy` 与 `orderEdges`。
