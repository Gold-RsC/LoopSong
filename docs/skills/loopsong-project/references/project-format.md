# 工程格式与执行语义

> 对应规范第 0–4 节：交付标准、最小工程、顶层结构与 ID 规则、块实例、连线与执行语义。目标是**只产出一个 JSON 文件**，由用户导入 LoopSong 后即可编译、运行、观察波形。

## 0. 交付标准

生成的文件必须满足：

1. 一个 UTF-8 编码的 `.json` 文件，根节点是对象。
2. `version` 固定为 `1`。
3. 不含注释、尾随逗号、`NaN`、`Infinity`、`undefined`；所有数值必须是有限的 JSON number。
4. 所有元件、连线、组件、函数的引用都能解析。
5. 所有必需输入都已连接，或在 `inputValues` 中给出设定值；每个输入端口最多只有一条连线。
6. 使用内置组件时，工程 `components` 数组可以省略其定义；导入器会自动补齐（见第 6 节）。
7. 使用自定义组件时，必须把完整组件定义放进 `components`。
8. 使用函数调用时，`functionCall` 的 `params.moduleId` / `params.method` 必须能解析；自定义函数对象完整定义写入 `functionModules`，内置 `builtin.module.*` 可省略并自动补齐（见第 7 节）。
9. **充分利用库函数（内置能力优先使用函数库而非组件库）**：内置组件与内置函数对象一一对应（28 个算法，含四种功率级，均有对应 `builtin.module.*`）。能用 `functionCall` 调用内置函数对象完成的功能，一律写成 `functionCall`，不要写成组件实例 `builtin.diansai-*`，也不要把等价算法展开成基础块；内置组件展开后每 tick 都要调度内部几十到上百个基础块，而函数对象只占一个 `functionCall` 节点并直接调用 JS 方法，运行速度明显更快、节点与连线也更少、用户更易读（理由见第 7 节）。即使需要展示控制 / 功率链路，也优先用语义化 `functionCall` 节点与组件边界表达。
10. **功率级函数化、其他部分适当组件化解耦**：标准功率级直接使用内置功率级函数对象；自定义功率级优先写成 `functionModules` 自定义函数对象（`init` 配置 L / C / R / fsw / dead_time / 初值等）；控制环组合、调制 / 模式切换、保护 / 均流、测量调理等相对独立的子系统适当封装为组件（端口语义化，避免把单个函数调用或单个块包成空壳组件）；需要分组展开查看组件内部时开启 `flatMode: true`（详见 `building.md` §8.7）。
11. **执行顺序约束**：`orderPolicy` 缺省 `"loose"`（松判）；`orderEdges` 只在没有既有数据 / 触发 / 顺序依赖、但语义上必须同 tick 先后的节点之间按最小必要原则添加。`orderPolicy: "strict"`（严判）必须保证顶层图与各组件定义图的 constexpr 阶段与逐拍调度阶段都有唯一拓扑序；不得擅自把严判改成松判。详见第 3.4 节。
12. 生成完成后执行第 10 节检查清单；不要输出把算法展开成一堆基础块或大段散落在顶层、难以维护的工程。

交付方式：只输出单个 JSON 工程文件，由用户导入 LoopSong；不需要依赖界面操作或快捷键。

---

## 1. 最小可运行工程

下面这份文件可以直接导入并运行：常量 2 经过增益 3，示波器观察输出。

```json
{
  "version": 1,
  "meta": {
    "name": "AI 最小示例",
    "createdAt": "2026-12-14T00:00:00.000Z",
    "updatedAt": "2026-12-14T00:00:00.000Z"
  },
  "global": {
    "tickRate": 20000,
    "mode": "realtime"
  },
  "blocks": [
    {
      "id": "src",
      "type": "constant",
      "name": "输入 2",
      "position": { "x": 80, "y": 160 },
      "params": { "value": 2 },
      "constexpr": true
    },
    {
      "id": "gain",
      "type": "gain",
      "name": "增益 3",
      "position": { "x": 340, "y": 160 },
      "params": { "k": 3 }
    },
    {
      "id": "scope",
      "type": "scope",
      "name": "示波器",
      "position": { "x": 600, "y": 160 },
      "params": {
        "bufferSize": 100000,
        "timeWindow": 0.02,
        "triggerMode": "auto",
        "triggerEdge": "rising",
        "triggerLevel": 0,
        "triggerSource": "",
        "triggerHoldoff": 0,
        "triggerPreFraction": 0.3
      }
    }
  ],
  "connections": [
    {
      "id": "c1",
      "from": { "blockId": "src", "port": "v" },
      "to": { "blockId": "gain", "port": "u" }
    },
    {
      "id": "c2",
      "from": { "blockId": "gain", "port": "y" },
      "to": { "blockId": "scope", "port": "ch1" }
    }
  ],
  "components": []
}
```

要点：

- 块实例不包含 `trigger` 对象（导入时忽略 `trigger` 字段）；所有非 constexpr 块每个 tick 都按拓扑序执行，执行时机由触发源与触发体电平门控决定。
- `constant` 的 `constexpr` 是固定的；写不写都会被强制为常量表达式。
- `position` 只影响画布布局，不影响仿真。建议按数据流从左到右排布。

---

## 2. 顶层结构与 ID 规则

```json
{
  "version": 1,
  "meta": { "name": "工程名", "createdAt": "ISO 时间", "updatedAt": "ISO 时间" },
  "global": { "tickRate": 20000, "mode": "realtime" },
  "orderPolicy": "loose",
  "blocks": [],
  "connections": [],
  "orderEdges": [],
  "components": [],
  "functionModules": [],
  "functionInstances": [],
  "signals": {}
}
```

| 字段                       | 规则                                                                                                                                                                                                                                                                                           |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`                  | 必须是数字 `1`。                                                                                                                                                                                                                                                                               |
| `meta.name`                | 1–120 字符工程名。                                                                                                                                                                                                                                                                             |
| `meta.createdAt/updatedAt` | 非空字符串，推荐 ISO 8601。                                                                                                                                                                                                                                                                    |
| `global.tickRate`          | 整数，1–1,000,000；仿真步长 `dt = 1 / tickRate` 秒。                                                                                                                                                                                                                                           |
| `global.mode`              | `"realtime"`（默认，推荐）按真实时间节拍推进，每墙钟秒最多推进 tickRate 个 tick，适合在浏览器中交互观察；`"max"` 不受墙钟限制尽快推进，仅用于用户明确要求的离线批量仿真 / 性能测试。**生成工程默认写 `"realtime"`，除非用户明确要求，否则不要写 `"max"`。**                                    |
| `blocks`                   | 顶层元件 / 组件 / 函数实例数组。                                                                                                                                                                                                                                                               |
| `connections`              | 顶层连线数组。                                                                                                                                                                                                                                                                                 |
| `orderPolicy`              | 可选，`"loose"`（默认，松判）或 `"strict"`（严判）。松判只做顺序约束结构校验；严判额外要求每张检查图（工程顶层与每个组件定义）的 constexpr 阶段与逐拍调度阶段均有唯一拓扑序，存在并列可执行节点即校验失败并阻止编译 / 运行。组件定义内部统一遵循工程级模式。详见 §3.4。                                                                                          |
| `orderEdges`               | 可选，顶层顺序连线数组 `[{ id, from, to }]`，`from` / `to` 为同一张图内的 block id；与 `connections` 完全独立，不传数据、不占端口、不参与信号类型 / 触发作用域 / 引脚统计。缺省 `[]`。组件定义内部也可有自己的 `orderEdges`。                                                                              |
| `components`               | 自定义组件定义数组；可省略，默认 `[]`。内置组件定义可省略，导入时自动补齐。                                                                                                                                                                                                                    |
| `functionModules`          | 可选，函数对象模块定义数组；引用 `builtin.module.*` 的内置模块可省略并在导入时自动补齐。自定义函数对象必须写在这里。                                                                                                                                                                           |
| `functionInstances`        | 可选，对象实例初始化参数配置数组 `{id, moduleId, initArgs}`；`id` 对应 `functionCall.params.instanceId`，`moduleId` 对应 `params.moduleId`；缺省时使用模块 `params` 的默认值。                                                                                                                 |
| `flatMode`                 | 可选布尔值，缺省 `false`；开启组件扁平模式：画布上组件实例以轻量虚线框展开显示真实可交互的内部节点、端口与连线（支持嵌套），可在工程设置中开关；不影响仿真语义。                                                                                                                               |
| `testbench`                | 可选，设计目标 / 测试台配置：`{ name?, description?, seconds?, ticks?, scenarios?, metrics }`，供命令行 `eval evaluate` / `eval sweep` 与 AI 调参使用；不影响正常仿真。字段与指标类型详见 [`testbench/overview.md`](testbench/overview.md) 与 [`testbench/metrics.md`](testbench/metrics.md)。 |
| `signals`                  | 可选，信号别名映射 `{ "别名": "blockId.port" }`（如 `{ "Uo": "plant.v_out" }`）；别名只允许字母 / 数字 / 下划线且不以数字开头，目标为运行时信号 id；CLI、testbench 指标与表达式可引用别名。                                                                                                    |

ID 规则（唯一标识用英文，中文只做显示名）：

- **元素 `id` 是唯一引用键**：块 `id`、组件 `id`、函数对象模块 `id` 使用不重复的英文标识（小写字母、数字、下划线，如 `gain_1`、`pi_voltage`、`component_1`、`function_1`）；同类型多个元素用 `_1`、`_2` 等数字后缀区分；不要用中文、空格或标点作为 `id`。
- **中文名只做显示**：`name`（块 / 组件 / 函数对象名称）与 `label`（端口 / 参数 / 方法显示名）写中文可读名称；连线、引用、事件路径、testbench 指标、别名目标等一律使用 `id`，不依赖中文名。
- 同一张图内 `block.id` 唯一；`connection.id` 唯一（推荐 `wire_1` 等英文标识）；`variable` 元件的 `name` 也在同一张图内查重，必须唯一。
- 组件 ID 在整个工程中唯一；组件实例块的 `id` 与组件定义 ID 属于不同命名空间但同样使用英文标识（如组件 `ctrl` 的实例 `ctrl_1`；自动生成的组件定义 `component_1` 对应实例块 `component_block_1`）。
- 组件的接口 ID、参数 ID 在组件内唯一。
- 组件参数 ID 不能叫 `componentId`；组件接口 ID 不能使用保留系统端口名 `__trigger` / `__done`。
- 函数对象模块 ID 在 `functionModules` 中唯一，自定义模块不要以 `builtin.` 开头（内置模块保留 `builtin.module.*` 命名空间）；同一模块内方法名唯一；同一方法内端口 ID 唯一且不能使用保留系统端口名 `__trigger` / `__done`；getter 字段 ID 唯一且不能使用这两个保留名，也不能使用 `data_ready`（就绪标志只能由函数体内的 `dataReady()` 特殊方法读取并清除，通用 getter 禁止声明或读取）；模块 `params` 的 ID 唯一且不能叫 `componentId` / `functionDefinition`。
- 界面新建元件 / 组件 / 函数对象会自动生成 `gain_1`、`component_1`、`function_1`、`pi_update_1` 这类英文唯一标识；已有的 ASCII 标识保持兼容，校验会对包含中文或空格的元素 `id` 给出警告。
- 导入时忽略 `groups`、`group`、`role`、`comment`、顶层 `presentation` 展示模式与组件级 `presentation` 字段；需要按功率、控制等功能域分组展示时，把各功能域封装为组件并把工程 `flatMode` 设为 `true`（或在工程设置中开启扁平模式，见 `components.md`）。

---

## 3. 块实例（BlockInstance）

```json
{
  "id": "gain1",
  "type": "gain",
  "name": "增益 3",
  "position": { "x": 340, "y": 160 },
  "params": { "k": 3 },
  "constexpr": false
}
```

| 字段          | 必需 | 说明                                                                                                                                                                                                           |
| ------------- | ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`          | 是   | 图内唯一。                                                                                                                                                                                                     |
| `type`        | 是   | 元件类型、`"component"` 或 `"functionCall"`（兼容加载 `"userFunction"`）。                                                                                                                                      |
| `name`        | 是   | 1–120 字符显示名。                                                                                                                                                                                             |
| `position`    | 是   | `{x, y}`，有限数值。                                                                                                                                                                                           |
| `params`      | 是   | 类型相关参数；缺失键按元件默认值补齐。推荐显式写全。                                                                                                                                                           |
| `constexpr`   | 否   | 常量表达式标记；常量源强制为 `true`。一般生成工程时只给常量源写 `true`。                                                                                                                                       |
| `inputValues` | 否   | 未连接输入端口的直接设定常数，格式 `{"端口id": 数值}`（bool / trigger 端口只能为 `0` 或 `1`）。端口一旦接线，对应设定值自动停用；用于替代只为一个常数输入而添加的常量块（例如 `a+1` 给 `sum` 的 `b` 写 `1`）。 |

### 3.1 触发作用域、`__done` 与冻结语义

- 块的执行时机由触发源与触发体电平门控决定；块实例不包含 `period / offset / priority` 触发调度字段，导入时忽略块上的 `trigger` 字段。
- 触发相关端口显示名与 JSON 字段：触发源输出端口 id 为 `trig`，显示为「触发输出」；通用触发输入端口 id 为 `__trigger`，显示为「触发输入」；触发完成输出端口 id 为 `__done`，显示为「触发完成」（仅接入 `__trigger` 后存在）。
- **根作用域（系统级 tick）**：没有接入 `__trigger` 的节点处于根作用域，每个 tick 按拓扑序执行一次；根作用域节点**不拥有也不显示 `__done`**。
- **作用域可视化**：仅在作用域入口节点（直接由真实触发源触发的节点）左侧显示固定触发品红 `#e879f9` 的极简色条；根作用域节点与触发源节点不显示色条，不画包围框、不叠加徽标；悬停节点或触发连线只高亮所属作用域。
- **触发作用域节点**：`__trigger` 被连接的节点离开根作用域，成为触发作用域节点，并自动获得系统输出 `__done`（`kind: "trigger"`）：
  - `__done` 是系统端口，不写入组件接口 / 方法接口，组件定义不能声明 `__trigger` 或 `__done`；
  - 本 tick **实际执行**时 `__done = 1`；被触发门控为低而冻结时 `__done = 0`；
  - 触发作用域节点自动带可选输入 `__trigger`（除示波器、数显笔与组件内部接口块外，所有元件、组件实例、旧 `userFunction`、`functionCall`（含 getter）节点均适用）。
- **用 `__done → __trigger` 延续作用域**：
  - `triggerClock.trig → A.__trigger`、`A.__done → B.__trigger`、`B.__done → C.__trigger` 表示同 tick 内先 A、再 B、再 C；由拓扑排序保证顺序；
  - 上游冻结时 `__done` 无效（0），下游随之冻结，整条链不读取输入、不执行、数据 / bool 输出保留上一拍；数据输出“保留旧值”不代表下游还能被执行；
  - 冻结时节点的触发语义输出（触发源输出、`__done`、函数 trigger 输出）清零，避免残留高电平误触发下游；
  - 同一节点的 `__done` 可扇出到多个下游 `__trigger`：本节点每 tick 只执行一次，多个下游全部排在其后执行；若下游之间还要顺序，继续用下游的 `__done` 串链。
- **单父作用域，不允许汇合**：每个 `__trigger` 只允许一个触发来源；多个触发源 / `__done` 连接同一个 `__trigger` 会被校验拒绝（重复连线错误）。需要跨作用域组合条件时，用 **bool 标志解耦**：条件输出 `bool` → 逻辑运算（`and/or/not/xor`）→ `triggerOut`（或显式触发转换）→ 唯一 `__trigger`；不要在触发层直接汇合。
- **触发不是数据，不允许触发回边 / 触发环**：任何包含触发语义连线（尤其是 `__trigger` 或 `__done` 边）的有向环都会被校验拒绝，也不会自动延迟。数据 / bool 反馈环仍允许并自动延迟一拍。
- **组件作用域继承**：
  - 组件实例接入 `__trigger` 后，整个组件内部图（含嵌套组件）继承外层作用域：外层触发为高时内部执行，为低时内部全部冻结且不读取输入；
  - 组件实例自身拥有系统输出 `__done`（表示组件本 tick 实际执行完成）；
  - 组件内部未单独接 `__trigger` 的块继承组件作用域，不单独显示 `__done`；内部若再接入自己的触发源，其触发输出开启内部子作用域；通过 `__done` 连接上游只延续触发链，不构成新的触发源；外层冻结时内部全部冻结；
  - 组件输出接口若声明 `kind: "trigger"`，触发语义会传入内部接口块；组件被冻结时组件输出接口的触发输出也会清零。
- **触发源被门控**：`triggerClock` / `triggerStart` / `triggerOut` 默认在根作用域产生触发；若它们自身接入 `__trigger`，同样成为作用域节点并获得 `__done`，冻结时其触发输出清零。
- 触发输入不能直接设定常数；`__trigger` / `__done` 连线不属于普通数据输入映射，也不属于 `inputValues`。
- 连线类型约束（校验层）：触发输出可以连接触发输入或布尔使能输入（`kind: "bool"`，例如采样保持 `enable`）；触发输出不能连接 `number` 输入；`number` / `bool` 等非触发输出不能连接触发输入。需要把 bool / 数值变成触发时，用 `triggerOut`；需要把触发用于数值运算时，用 `triggerToData` 显式转换为 `0 / 1` 数据。例外：示波器（`scope`）通道与数显笔（`probe`）探针是测量输入，可接收任意信号（number / bool / trigger）。
- 触发源元件：
  - `triggerClock`：`params.period`（默认 100）、`params.offset`（默认 0），在 `tick >= offset && (tick - offset) % period === 0` 时输出单 tick 脉冲；可选 `enable` 输入（未连接视为使能）。
  - `triggerStart`：复位后首个 tick 输出一次单 tick 脉冲。
  - `triggerOut`：把数值 / bool 转换为触发；`mode` 支持 `rising`（默认）、`falling`、`change`、`level`（输入为真时持续输出高电平）。
  - `triggerToData`：把触发信号显式转换为 `0 / 1` 数值数据，供算术 / 函数数值输入使用。
- 数据边是无条件的数据触发依赖：上游值更新后下游在同一 tick 内按拓扑序重算；`__trigger` / `__done` 是显式执行作用域依赖。
- 数据 / bool 反馈环：成环回边由引擎自动识别为延迟边并读取上一 tick 快照（UI 以目标输入端口 `z⁻¹` 与点划线标记），`unitDelay` 作为显式 z⁻¹ 元件断开组合回边；若 `unitDelay` 位于数据 / bool 反馈环中，进入它的连线会以显式 z⁻¹ 回边标记，延迟只由该元件承担一次。触发线只表达执行作用域与顺序，不允许回边成环。

### 3.2 constexpr

- 输入全部为常数（未连接，或来自常量 / 已标记 constexpr 的输出）的块可以标记 `constexpr`。
- 标记后只在启动阶段按拓扑序求值一次，随后退出调度；上游参数变化时在下一 tick 重新求值。
- 组件只有在所有输入为常数、内部元件 / 组件 / 函数全部标记 constexpr，且组件实例未被 `__trigger` 门控时才能标记。
- `constant` 常量源与 `componentParam` 参数源固定启用 constexpr，不能关闭。
- 生成仿真时**不要**给时钟、积分器、延迟、滤波器、控制器等含状态或时间相关的块标记 constexpr。
- 被 `__trigger` 门控的块、`functionCall` 函数调用节点与数显笔（`probe`）都不支持 constexpr，不要标记；函数调用 / 触发体由 `__trigger` 电平门控执行。

### 3.3 输入直接设定值 inputValues

- 所有元件、组件实例、函数实例以及组件内部块的输入端口，都可以在未接线时通过 `inputValues` 直接设置常数，键是输入端口 id，值必须是有限数值。
- **只有未连接的输入端口才启用设定值**：端口一旦有连线，设定值自动停用，始终使用输入信号；不要依赖设定值参与已连接端口。
- 需要常数输入的算术场景优先使用 `inputValues`，不要再额外拖入常量块，例如 `y = a + 1`：

  ```json
  {
    "id": "sum1",
    "type": "sum",
    "name": "a+1",
    "position": { "x": 320, "y": 160 },
    "params": { "signs": [1, 1, 0, 0] },
    "inputValues": { "b": 1 }
  }
  ```

- 必需输入在“已连接 **或** `inputValues` 提供了有限数值”时视为满足；两者都没有会报错并提示连接输入或填写设定值。
- `inputValues` 可以随时清空对应键；清空后该输入就是未设置状态，不会遗留隐藏默认值。未设置的可选输入按 0 处理（函数发生器 / 饱和等由内置参数兜底默认行为）。
- **`bool` / `trigger` 类型输入端口的设定值只能是 `0` 或 `1`**，其他数值会被校验拒绝。
- 组件内部块同样支持 `inputValues`；组件实例的输入端口设置 `inputValues` 后，若外部未接线，该常数会传入组件内部对应的输入接口。
- 组件定义端口可声明 `kind: "number" | "bool" | "trigger"`（缺省为 `number`）；bool / trigger 输入和输出会按对应语义在组件内部传播并着色，输入设定值同样只能为 `0` / `1`。
- 所有输入端口统一使用 `inputValues`：函数发生器的幅值 / 频率 / 相位 / 偏置、饱和 / 限幅的上下限等参数写 `inputValues`（导入时 `params.amplitude` 等历史参数键会自动迁移到 `inputValues`）；端口接线后设定值自动停用，改用输入信号。变量的 `set` 是写入端口，`initial` 只是变量状态初值。

### 3.4 执行顺序约束 orderEdges 与 orderPolicy

顺序连线是**图级纯排序约束**，不是信号端口，也不属于 `connections`：

```json
{ "id": "ord_1", "from": "update", "to": "getter" }
```

- **只影响调度先后**：保证同一 tick 内 `from` 先于 `to` 执行（`topoIndex` / `debugStep` / trace 均遵循）；不传递任何值、不增加输入 / 输出端口、不参与信号类型推导与端口校验。
- **不改变触发语义**：顺序连线不是触发源，不占用 `__trigger`，不产生 / 消耗 `__done`，不加入触发作用域，不传播冻结；`A.__done → B.__trigger` 仍只用于触发作用域 / 门控链。
- **最小必要原则**：数据 / 触发 / 既有顺序依赖已经能推出 `A → … → B` 时无需再加顺序连线（此时再加会产生 `order-redundant` warning）；只有没有既有依赖路径、语义上又必须同 tick 严格先后的节点对（如同一个函数对象实例的多个调用 / getter 共享状态、无输入或有副作用调用需要排序）才补最少量约束，不要给所有独立节点两两加线。无语义先后要求时沿用引擎默认拓扑序即可。
- **合法端点与组件复合语义**：同一张图内的所有节点（普通元件、`functionCall`（含 getter）、组件实例、`scope`、`probe`、组件接口 / 参数块）都可以作为端点；`from` / `to` 必须是该图内的 block id。组件实例作为端点时按**复合节点**展开：其内部全部已展开块（含触发完成节点）整体先于对端节点（或在 `to` 为组件实例时整体后于对端节点）。首版不支持跨组件边界排序（顶层 `orderEdges` 不能引用组件内部块；组件定义内部图可写自己的 `orderEdges`）。`from === to`、重复 `from → to`、重复 id、端点缺失都报错。
- **环路**：任何包含顺序连线的有向环都会校验 / 编译报错（含与数据、触发边组成的环）；纯数据 / bool 反馈环仍按原规则由引擎自动延迟一拍，指向 `unitDelay` 的输入仍作为显式延迟断开组合依赖。
- **constexpr 阶段**：按实际是否被常量分析折叠区分阶段：
  - `constexpr ↔ constexpr`：允许，控制常量阶段的求值先后；
  - `constexpr → 普通逐拍调度节点`：天然满足（常量阶段总先于逐拍），校验给 `order-cross-phase-redundant` warning，不阻断；
  - `逐拍调度节点 → 已折叠 constexpr`：无法满足，报 `order-backward-from-scheduled-to-constexpr` error；
  - 只标记 `constexpr: true` 但未被实际折叠的节点按普通逐拍调度节点处理；
  - 严判分别检查 constexpr 阶段与逐拍调度阶段的唯一性。
- **松判 / 严判**：
  - `orderPolicy: "loose"`（默认）：只对顺序连线做结构校验（端点缺失 / 自环 / 重复 / 环 / 跨阶段反向），不要求唯一拓扑序；
  - `orderPolicy: "strict"`：额外要求工程顶层与各组件定义图在 constexpr、逐拍调度两个阶段的 Kahn 拓扑排序均唯一；出现并列可执行节点报 `order-ambiguous` error，阻止校验 / 编译 / 运行，修复方式为补最少量顺序连线或调整依赖，或由用户决定切回松判。所有图内节点（含组件实例、示波器、数显笔、组件接口 / 参数块）都参与阶段唯一性检查；组件实例在父图中作为复合节点参与，组件内部图独立检查。
- 顺序约束随工程 JSON 保存与导入；`check autolayout` / `check layout` / `check pins` 不把顺序连线当作数据流依赖，也不会丢失 `orderEdges` / `orderPolicy`。

最小严判示例（两个没有因果关系的独立增益通过顺序约束固定为先 a 后 b）：

```json
{
  "version": 1,
  "meta": {
    "name": "严判顺序示例",
    "createdAt": "2026-12-21T00:00:00.000Z",
    "updatedAt": "2026-12-21T00:00:00.000Z"
  },
  "global": { "tickRate": 20000, "mode": "realtime" },
  "orderPolicy": "strict",
  "blocks": [
    {
      "id": "a",
      "type": "gain",
      "name": "先执行 A",
      "position": { "x": 80, "y": 160 },
      "params": { "k": 2 },
      "inputValues": { "u": 1 }
    },
    {
      "id": "b",
      "type": "gain",
      "name": "后执行 B",
      "position": { "x": 340, "y": 160 },
      "params": { "k": 3 },
      "inputValues": { "u": 1 }
    }
  ],
  "connections": [],
  "orderEdges": [{ "id": "ord_ab", "from": "a", "to": "b" }],
  "components": []
}
```

---

## 4. 连线与执行语义

```json
{ "id": "c1", "from": { "blockId": "src", "port": "v" }, "to": { "blockId": "gain", "port": "u" } }
```

规则：

- `from` 必须是源块的输出端口，`to` 必须是目标块的输入端口；端口 id 必须精确匹配。
- **每个输入端口最多一条连线**。需要多路汇合时，先用多个信号连接「求和」块的 `a/b/c/d`，或给未连接输入设置 `inputValues`。
- 必需输入必须连接或在 `inputValues` 中提供有限数值；可选输入可以省略。未连接的可选输入通常读 0，但以下情况例外：
  - 未连接且 `inputValues` 中设置了数值的端口使用该常数；端口一旦接线，设定值自动停用；
  - 函数发生器的幅值 / 频率 / 相位 / 偏置、饱和 / 限幅的上下限等端口未连接时使用块参数作为默认直接值；端口接线后参数与 `inputValues` 设定值全部停用；
  - `sum` 只累加已连接的输入（`inputValues` 激活的端口也算已提供输入）；
  - `scope` 只显示已连接或已设置 `inputValues` 的通道。
- 连线 JSON 本身不携带信号类型字段；bool / trigger 语义由端口定义与结构推导，用于连线类型校验与着色；引擎内部统一使用 Float64，`>= 0.5` 视为真。

执行顺序：

- 引擎每个 tick 按**数据流、触发作用域与显式顺序约束（`orderEdges`）拓扑序**执行所有非 constexpr 块，不按 JSON 数组顺序或画布位置；无环路径在同一 tick 内立即传播，下游能读到上游刚写入的值。需要保证没有因果关系的两个节点同 tick 严格先后时，按 §3.4 补最少量 `orderEdges`（不要用 `__done → __trigger` 代替纯排序）。
- 触发作用域节点只在所有门控（自身 `__trigger` 以及外层组件作用域）为 `>= 0.5` 的 tick 执行内部逻辑；冻结时跳过输入读取与方法调用，数据 / bool 输出保持，触发语义输出（含 `__done`）清 0。未接入 `__trigger` 的根作用域节点与触发源每个系统 tick 执行（触发源本身接入 `__trigger` 后同样受门控）。
- 组件实例的 `__done` 在其内部全部块执行完成后才设为有效并驱动下游作用域；组件内部嵌套触发链额外叠加内层门控。
- `constexpr` 块启动时求值，不参与每 tick 调度；被 `__trigger` 门控的块、函数调用节点与数显笔不能标记 constexpr。
- **调试单步（tick 内微步）**：`Simulation.debugStep()` 按拓扑序一次执行当前 tick 的一个非 constexpr 调度块，返回块 id / 名称 / 是否冻结 / 输出值 / 是否完成本 tick；`EngineStatus.debugStep` 与 `debugOutputs` 暴露最近一步与全部运行时块输出值。`advance()` 在 tick 中途调用时会先补完当前 tick 再继续，跳过冻结块时不读取输入、不产生新数据输出；`debugStep` 完成后才执行 `endTick` 与 delayed 快照并 `tick += 1`。运行时内部块 id 使用 `实例id::内部块id` 形式（例如 `inst::inner-gain`）。
- **数据 / bool 反馈环允许直接连线**：闭环中无法在同一 tick 内定序的数据 / bool 回边会被引擎自动标记为延迟边，读取上一 tick 的快照，不会形成代数环。控制环的测量反馈直接接回控制器输入即可，**不需要为了断开反馈环而额外插入 `unitDelay`**。触发线不允许回边成环。
- **触发依赖不能成环**：包含 `__trigger` / `__done` / 触发信号连线的环在校验与连线阶段被拒绝；需要状态反馈时通过数据 / bool 标志跨作用域解耦，而不是让触发边回环。
- **`unitDelay` 只用于算法明确需要一拍状态时**（如保存 `e[n−1]`、上一次输出、滤波器历史状态、显式一拍延迟线）。它在 tick 末采样输入、下一 tick 输出。普通数据 / bool 反馈环上额外串 `unitDelay` 会多出一拍延迟（等效多一个 `z⁻¹`），改变闭环相位和稳定性，AI 不要用它“修”反馈连接。
- 已内置的 PI / PID / PR / QPR、SOGI、SPLL、滤波器等组件内部已经包含各自需要的 `unitDelay` 状态，在顶层再次包裹反馈时不要再重复添加。

---
