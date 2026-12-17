---
name: loopsong-project-author
description: 为 LoopSong 生成可直接导入的单一 JSON 工程文件；包含 schema、内置元件 / 组件 / 函数库、仿真搭建方法、校验清单与常见错误。
---

# LoopSong 工程 JSON 生成指南

> 本文件面向没有 LoopSong 源码上下文的 AI / 自动化工具。目标是**只产出一个 JSON 文件**，由用户通过「文件 → 加载工程 JSON」导入后即可编译、运行、观察波形。
>
> 维护约定：任何影响工程 schema、元件库、组件库、函数库、触发 / constexpr 语义或导入行为的改动，必须同时更新本文件与 `CHANGELOG.md`。

---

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
9. **内置能力优先使用函数库而非组件库（性能要求）**：内置组件与内置函数对象一一对应（21 个算法均有对应 `builtin.module.*`）。能用 `functionCall` 调用内置函数对象完成的功能，优先写成 `functionCall`，不要写成组件实例 `builtin.diansai-*`；内置组件展开后每 tick 都要调度内部几十到上百个基础块，而函数对象只占一个 `functionCall` 节点并直接调用 JS 方法，运行速度明显更快、节点与连线也更少（理由见第 7 节）。
10. **可读性是硬性验收项**：控制回路达到第 8.7 节的触发条件时，必须封装为组件（使用内置函数对象或内置组件时以单个节点出现，也视为已封装）；顶层暴露控制内部算法块的工程视为不合格，即使能运行。
11. 生成完成后执行第 10 节检查清单；不要输出“能运行但扁平”的工程。

导入路径：顶栏「文件」→「加载工程 JSON」（`Ctrl+O`）。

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

- 块实例不再有 `trigger` 对象（旧工程中的 `trigger` 字段会在加载时被忽略并丢弃）；所有非 constexpr 块每个 tick 都按拓扑序执行，执行时机由触发源与触发体电平门控决定。
- `constant` 的 `constexpr` 是固定的；写不写都会被强制为常量表达式。
- `position` 只影响画布布局，不影响仿真。建议按数据流从左到右排布。

---

## 2. 顶层结构与 ID 规则

```json
{
  "version": 1,
  "meta": { "name": "工程名", "createdAt": "ISO 时间", "updatedAt": "ISO 时间" },
  "global": { "tickRate": 20000, "mode": "realtime" },
  "blocks": [],
  "connections": [],
  "components": [],
  "functionModules": [],
  "functionInstances": []
}
```

| 字段                       | 规则                                                                                                                                                                                                                                                        |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`                  | 必须是数字 `1`。                                                                                                                                                                                                                                            |
| `meta.name`                | 1–120 字符工程名。                                                                                                                                                                                                                                          |
| `meta.createdAt/updatedAt` | 非空字符串，推荐 ISO 8601。                                                                                                                                                                                                                                 |
| `global.tickRate`          | 整数，1–1,000,000；仿真步长 `dt = 1 / tickRate` 秒。                                                                                                                                                                                                        |
| `global.mode`              | `"realtime"`（默认，推荐）按真实时间节拍推进，每墙钟秒最多推进 tickRate 个 tick，适合在浏览器中交互观察；`"max"` 不受墙钟限制尽快推进，仅用于用户明确要求的离线批量仿真 / 性能测试。**生成工程默认写 `"realtime"`，除非用户明确要求，否则不要写 `"max"`。** |
| `blocks`                   | 顶层元件 / 组件 / 函数实例数组。                                                                                                                                                                                                                            |
| `connections`              | 顶层连线数组。                                                                                                                                                                                                                                              |
| `components`               | 自定义组件定义数组；可省略，默认 `[]`。内置组件定义可省略，导入时自动补齐。                                                                                                                                                                                 |
| `functionModules`          | 可选，函数对象模块定义数组；引用 `builtin.module.*` 的内置模块可省略并在导入时自动补齐。自定义函数对象必须写在这里。                                                                                                                                        |
| `functionInstances`        | 可选，对象实例初始化参数配置数组 `{id, moduleId, initArgs}`；`id` 对应 `functionCall.params.instanceId`，`moduleId` 对应 `params.moduleId`；缺省时使用模块 `params` 的默认值。                                                                              |

ID 规则：

- 同一张图内 `block.id` 唯一；`connection.id` 唯一；`variable` 元件的 `name` 也在同一张图内查重，必须唯一。
- 组件 ID 在整个工程中唯一。
- 组件的接口 ID、参数 ID 在组件内唯一。
- 组件参数 ID 不能叫 `componentId`；组件接口 ID 不能使用保留系统端口名 `__trigger` / `__done`。
- 函数对象模块 ID 在 `functionModules` 中唯一，自定义模块不要以 `builtin.` 开头；同一模块内方法名唯一；同一方法内端口 ID 唯一且不能使用保留系统端口名 `__trigger` / `__done`；getter 字段 ID 唯一且不能使用这两个保留名，也不能使用 `data_ready`（就绪标志只能由函数体内的 `dataReady()` 特殊方法读取并清除，通用 getter 禁止声明或读取）；模块 `params` 的 ID 唯一且不能叫 `componentId` / `functionDefinition`。
- 推荐使用可读 ID：`src`、`err`、`pi`、`plant`、`scope`、`c-vout`。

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
| `type`        | 是   | 元件类型、`"component"` 或 `"functionCall"`（旧工程的 `"userFunction"` 仍可加载）。                                                                                                                            |
| `name`        | 是   | 1–120 字符显示名。                                                                                                                                                                                             |
| `position`    | 是   | `{x, y}`，有限数值。                                                                                                                                                                                           |
| `params`      | 是   | 类型相关参数；缺失键按元件默认值补齐。推荐显式写全。                                                                                                                                                           |
| `constexpr`   | 否   | 常量表达式标记；常量源强制为 `true`。一般生成工程时只给常量源写 `true`。                                                                                                                                       |
| `inputValues` | 否   | 未连接输入端口的直接设定常数，格式 `{"端口id": 数值}`（bool / trigger 端口只能为 `0` 或 `1`）。端口一旦接线，对应设定值自动停用；用于替代只为一个常数输入而添加的常量块（例如 `a+1` 给 `sum` 的 `b` 写 `1`）。 |

### 3.1 触发作用域、`__done` 与冻结语义

- 所有元件不再自带 `period / offset / priority` 触发调度字段；旧工程的块 `trigger` 字段会被忽略。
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
- **只有未连接的输入端口才启用设定值**：端口一旦有连线，设定值被忽略且不再生效，始终使用输入信号；不要依赖设定值参与已连接端口。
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
- 所有输入端口统一：函数发生器的幅值 / 频率 / 相位 / 偏置、饱和 / 限幅的上下限等旧参数键（`params.amplitude` 等）在导入旧工程时会自动迁移到 `inputValues`；新生成工程推荐直接写 `inputValues`。端口接线后设定值与旧参数全部停用，改用输入信号。变量的 `set` 不再映射 `initial`，`initial` 只是变量状态初值。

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

- 引擎每个 tick 按**数据流与触发作用域拓扑序**执行所有非 constexpr 块，不按 JSON 数组顺序或画布位置；无环路径在同一 tick 内立即传播，下游能读到上游刚写入的值。
- 触发作用域节点只在所有门控（自身 `__trigger` 以及外层组件作用域）为 `>= 0.5` 的 tick 执行内部逻辑；冻结时跳过输入读取与方法调用，数据 / bool 输出保持，触发语义输出（含 `__done`）清 0。未接入 `__trigger` 的根作用域节点与触发源每个系统 tick 执行（触发源本身接入 `__trigger` 后同样受门控）。
- 组件实例的 `__done` 在其内部全部块执行完成后才设为有效并驱动下游作用域；组件内部嵌套触发链额外叠加内层门控。
- `constexpr` 块启动时求值，不参与每 tick 调度；被 `__trigger` 门控的块、函数调用节点与数显笔不能标记 constexpr。
- **调试单步（tick 内微步）**：`Simulation.debugStep()` 按拓扑序一次执行当前 tick 的一个非 constexpr 调度块，返回块 id / 名称 / 是否冻结 / 输出值 / 是否完成本 tick；`EngineStatus.debugStep` 与 `debugOutputs` 暴露给画布高亮与端口数值显示。`advance()` 在 tick 中途调用时会先补完当前 tick 再继续，跳过冻结块时不读取输入、不产生新数据输出；`debugStep` 完成后才执行 `endTick` 与 delayed 快照并 `tick += 1`。界面入口为工具栏「调试单步」或 `Shift+S`；跳过块在浮条显示「跳过」并使用灰色虚线样式，节点显示灰色虚线描边与「跳过 · 不读取」徽标且不高亮出边，与正在执行块的蓝色高亮区分。组件编辑器顶部同样提供「调试单步」，进入组件后可继续调试：运行时内部块 id（`实例::内部块`）映射回编辑器本地节点高亮，输出值按内部块 id 后缀匹配显示。
- **数据 / bool 反馈环允许直接连线**：闭环中无法在同一 tick 内定序的数据 / bool 回边会被引擎自动标记为延迟边，读取上一 tick 的快照，不会形成代数环。控制环的测量反馈直接接回控制器输入即可，**不需要为了断开反馈环而额外插入 `unitDelay`**。触发线不允许回边成环。
- **触发依赖不能成环**：包含 `__trigger` / `__done` / 触发信号连线的环在校验与连线阶段被拒绝；需要状态反馈时通过数据 / bool 标志跨作用域解耦，而不是让触发边回环。
- **`unitDelay` 只用于算法明确需要一拍状态时**（如保存 `e[n−1]`、上一次输出、滤波器历史状态、显式一拍延迟线）。它在 tick 末采样输入、下一 tick 输出。普通数据 / bool 反馈环上额外串 `unitDelay` 会多出一拍延迟（等效多一个 `z⁻¹`），改变闭环相位和稳定性，AI 不要用它“修”反馈连接。
- 已内置的 PI / PID / PR / QPR、SOGI、SPLL、滤波器等组件内部已经包含各自需要的 `unitDelay` 状态，在顶层再次包裹反馈时不要再重复添加。

---

## 5. 基础元件库

所有类型都可以直接出现在 `blocks` 中（`componentInput` / `componentOutput` / `componentParam` 除外，它们只能出现在组件定义内部）。

### 5.1 信号源

| type       | 输入（可选）                                    | 输出      | 参数                                                                                                                             | 说明                                                                                                                                                                                                           |
| ---------- | ----------------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `variable` | `set`（写入，可选）                             | `v`       | `initial=0`                                                                                                                      | 同一张图内变量名必须唯一。`set` 输入与其他输入一致：未连接时可用 `inputValues.set` 直接设定；接线或设定值都从第一拍直接输出该值，否则输出 `initial`。不再有噪声相关参数（噪声请用函数发生器的 `noise` 波形）。 |
| `constant` | —                                               | `v`       | `value=1`                                                                                                                        | 常量源，强制 constexpr。                                                                                                                                                                                       |
| `clock`    | —                                               | `t`、`dt` | —                                                                                                                                | 当前仿真时间与步长；`dt=1/tickRate`。                                                                                                                                                                          |
| `function` | `amplitude?`、`frequency?`、`phase?`、`offset?` | `y`       | `waveform="sine"`、`amplitude=1`、`frequency=50`、`phase=0`、`offset=0`、`duty=0.5`、`startTime=0`、`softStart=0`、`noiseSeed=1` | 信号发生器。波形：`sine/cosine/square/triangle/sawtooth/pulse/step/ramp/dc/noise`。端口未连接时使用 `inputValues` 或默认参数；端口接线后设定值与参数停用，从第一拍起跟随输入。                                 |

### 5.2 触发

触发源与转换元件如下；除示波器、数显笔与组件内部接口块外，任意元件 / 组件 / 函数调用节点（含 getter）连接 `__trigger` 后进入触发作用域并获得系统输出 `__done`（仅接入 `__trigger` 时存在，不写入组件 / 方法接口定义）。

| type            | 输入                           | 输出     | 参数 / 说明                                                                                                                                                                |
| --------------- | ------------------------------ | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `triggerClock`  | `enable?`（bool，未接=使能）   | `trig`   | `period=100`、`offset=0`（tick）；到期 tick 输出单 tick 触发脉冲。                                                                                                         |
| `triggerStart`  | —                              | `trig`   | 复位 / 启动后首个 tick 输出一次脉冲。                                                                                                                                      |
| `triggerOut`    | `u`（bool / 数值）             | `trig`   | `mode="rising"`，可选 `rising/falling/change/level`；边沿模式输出单 tick 脉冲，`level` 在输入为真时持续输出高电平（触发体每 tick 执行）；用于 bool / 数据 → 触发转换。     |
| `triggerToData` | `trig`（trigger）              | `y`      | 显式触发 → 数据转换：输出数值 `0 / 1`，可参与算术 / 函数数值输入；示波器与数显笔无需转换即可直接接收触发信号。                                                             |
| `__trigger`     | 任意可执行节点自动带的系统输入 | —        | 可选；每个 `__trigger` 只允许一个触发来源，不允许把多个 `__done` / 触发源汇合到同一 `__trigger`；接入后节点拥有系统输出 `__done`。                                         |
| `__done`        | —                              | 系统输出 | 仅当节点已接入 `__trigger` 时存在（`kind: "trigger"`）：本 tick 实际执行时为 1，冻结时为 0；可连接下游 `__trigger` 延续作用域或扇出到多个下游。不写入组件 / 函数接口定义。 |

### 5.3 数学 / 对象

| type          | 输入                     | 输出                  | 参数 / 说明                                                                                                                                                                       |
| ------------- | ------------------------ | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sum`         | `a?`、`b?`、`c?`、`d?`   | `y`                   | `signs` 是 `a/b/c/d` 各自的比例系数，长度 4 的数值数组，默认 `[1,1,1,1]`；未连接输入可用 `inputValues` 直接给常数（如 `b:1`）；只累加已连接或已设 `inputValues` 的项。            |
| `gain`        | `u`                      | `y`                   | `k=1`；`y=k·u`。                                                                                                                                                                  |
| `multiply`    | `a`、`b`                 | `y`                   | `y=a·b`。                                                                                                                                                                         |
| `divide`      | `a`（分子）、`b`（分母） | `y`                   | `y=a/b`；`b=0` 时输出 0。                                                                                                                                                         |
| `integrator`  | `u`                      | `y`                   | `initial=0`；Euler 积分 `y += u·dt`。                                                                                                                                             |
| `saturation`  | `u`、`min?`、`max?`      | `y`                   | `min=-1`、`max=1`；上下限未连接用参数，连接后立即跟随输入。                                                                                                                       |
| `unitDelay`   | `u`                      | `y`                   | `initial=0`；输出上一 tick 的输入，tick 末采样。仅用于算法明确需要一拍状态的场合（历史值 / 延迟线）；数据 / bool 普通反馈环由引擎自动延迟回边，不需要额外插入；触发线不允许成环。 |
| `sinCos`      | `theta`                  | `sin`、`cos`、`angle` | `method="exact"` 或 `"lut"`；`angle` 为归一化到 `[0, 2π)` 的角度（LUT 模式使用模板的 3.1415926·2 周期）。                                                                         |
| `sqrt`        | `u`                      | `y`                   | `u<=0` 时输出 0。                                                                                                                                                                 |
| `atan2`       | `y`、`x`                 | `theta`               | `atan2(y,x)`，弧度。                                                                                                                                                              |
| `abs`         | `u`                      | `y`                   | 绝对值。                                                                                                                                                                          |
| `min` / `max` | `a`、`b`                 | `y`                   | 二元最小 / 最大值。                                                                                                                                                               |
| `pow`         | `a`、`b`                 | `y`                   | `a^b`；非有限结果输出 0。                                                                                                                                                         |
| `exp`         | `u`                      | `y`                   | 指数；内部限制到 `exp(709)`。                                                                                                                                                     |
| `ln`          | `u`                      | `y`                   | 自然对数；`u<=0` 时输出 0。                                                                                                                                                       |
| `round`       | `u`                      | `y`                   | `mode="floor"`，可选 `floor/ceil/round/trunc`。                                                                                                                                   |
| `mod`         | `a`、`b`                 | `y`                   | 取余，结果与除数同号；`b=0` 时输出 0。                                                                                                                                            |
| `sign`        | `u`                      | `y`                   | -1 / 0 / 1。                                                                                                                                                                      |
| `accumulator` | `x`、`reset?`            | `y`、`prev`           | `initial=0`；每 tick `y += x`；`reset>=0.5` 时本拍先清零。`prev` 是更新前值。                                                                                                     |
| `sampleHold`  | `u`、`enable`            | `y`                   | `initial=0`；`enable>=0.5` 时采样 `u`，否则保持。                                                                                                                                 |

### 5.4 逻辑

| type      | 输入             | 输出 | 参数 / 说明                                                 |
| --------- | ---------------- | ---- | ----------------------------------------------------------- |
| `compare` | `a`、`b`         | `y`  | `mode="gt"`，可选 `gt/ge/lt/le/eq/ne`；真输出 1，假输出 0。 |
| `select`  | `cond`、`a`、`b` | `y`  | `cond>=0.5` 时选 `a`，否则选 `b`。                          |
| `and`     | `a`、`b`         | `y`  | 逻辑与。                                                    |
| `or`      | `a`、`b`         | `y`  | 逻辑或。                                                    |
| `not`     | `u`              | `y`  | 逻辑非。                                                    |
| `xor`     | `a`、`b`         | `y`  | 逻辑异或。                                                  |

### 5.5 示波器与数显笔

`scope` 与 `probe`（数显笔）只能放在顶层工程，不能放进组件内部。

| 字段 / 参数          | 说明                                                            |
| -------------------- | --------------------------------------------------------------- |
| 输入                 | `ch1` … `ch8` 全部可选；可接入任意 number / bool / trigger 信号 |
| `bufferSize`         | 每通道缓冲点数，整数且 `>=100`，默认 100000                     |
| `timeWindow`         | 显示时间窗，秒，`>= 0.0001`，默认 0.02                          |
| `triggerMode`        | `auto` / `normal` / `free`                                      |
| `triggerEdge`        | `rising` / `falling`                                            |
| `triggerLevel`       | 触发电平                                                        |
| `triggerSource`      | 触发源；通常留空，留空或指定通道未连接时使用第一个已连接通道    |
| `triggerHoldoff`     | 两次有效触发之间的最小时间间隔（秒），`>=0`，默认 0（关闭）     |
| `triggerPreFraction` | 触发点在显示窗口中的位置占比，`0..0.99`，默认 0.3（30% 预触发） |

建议至少连接一个通道；完全没有已连接或设定了 `inputValues` 的通道时校验给出警告，但不阻止编译；未连接的通道不参与显示与导出。

数显笔（`probe`）是画布上的单点测试笔 / 数字读数元件：

| type    | 输入              | 输出 | 参数 / 说明                                                                                                                                                                                                                                                                               |
| ------- | ----------------- | ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `probe` | `u`（探针，必需） | —    | `decimals=3`。高阻并联只读采样，不改变原电路数据流；`decimals` 为显示小数位（0–6）；运行时读取当前值并统计最小 / 最大 / 平均 / RMS，界面提供「归零」按钮清空当前读数与累计统计后重新测量。可直接并联到 number / bool / trigger 信号；不自动附加 `__trigger`；仅限顶层，不支持 constexpr。 |

### 5.6 隐藏 / 兼容块

以下块仍能加载，但不建议在新工程中使用：

- 原生控制器：`pOnly`、`pi`、`pd`、`pid`、`pr`、`qpr`。请改用函数库中的 `builtin.module.p/pi/pd/pid/pr/qpr` 函数对象（优先，速度快），或组件库中的 `builtin.diansai-*` 控制器组件。
- 旧 `userFunction` 函数块：仅为兼容旧工程保留（详见 7.3）；新工程使用 `functionCall` + `functionModules`。
- 组件接口块：`componentInput`、`componentOutput`、`componentParam`。只在组件定义的内部图中使用，详见第 6 节。
- 旧工程中的 `clamp` 会在导入时自动迁移为 `saturation`。

---

## 6. 组件库

> **性能提示（优先函数库）**：内置组件库与内置函数库的算法一一对应。除非用户明确要求使用组件 / 展开内部图，或需要自定义内部结构，否则内置算法优先使用函数库 `functionCall` + `builtin.module.*`，不要优先使用 `builtin.diansai-*` 组件。组件编译时会把内部图展开为基础块并每 tick 调度，函数对象则只保留一个 `functionCall` 节点调用 JS 方法，运行更快。

组件是封装好的子图。实例块使用 `type: "component"`，`params.componentId` 指向组件定义；组件参数直接写在实例 `params` 的顶层。

```json
{
  "id": "pi1",
  "type": "component",
  "name": "PI 电压环",
  "position": { "x": 320, "y": 180 },
  "params": {
    "componentId": "builtin.diansai-pi",
    "kp": 1.2,
    "ki": 80,
    "out_min": -12,
    "out_max": 12,
    "initial_output": 0
  }
}
```

注意：

- 组件的输入端口默认都是必需的，必须逐条连接（或在实例 `inputValues` 中提供设定值）；组件定义中显式标了 `optional: true` 的输入可以省略（例如 SPWM 的 `phase` 外部相位输入，仅在 `phase_sync=true` 时需要连接）。实例上的 `__trigger` 是可选触发输入；接入后实例成为触发作用域节点并获得系统输出 `__done`，内部全部块继承该作用域，外层冻结时内部全部冻结且不读取输入。
- 输出端口用组件定义中的 id，例如 `out1`、`out2`；不要用显示标签当端口 id。
- `params.componentId` 不能省略；其余参数可以省略并使用组件默认值，但推荐写全。
- 组件实例不再有 `trigger` 配置；未连接 `__trigger` 时位于根作用域、内部所有块每 tick 按拓扑序执行；实例接入 `__trigger` 后整个内部图受触发作用域门控，并可通过实例的 `__done → 下游.__trigger` 延续作用域。组件内部可通过 `__done → 内部节点.__trigger` 延续触发链（不算新触发源），也可接入内部触发源开启子作用域；外层冻结时内部全部冻结。

### 6.1 组件随工程导入

- **自定义组件定义会随工程 JSON 一起保存和导入**：定义写在 `components` 中，实例通过 `params.componentId` 引用；导入同一个工程文件即可恢复组件和实例，不需要另外导入组件库。
- **节点坐标也会随工程保存 / 恢复**：元件、组件、函数实例以及组件内部块的 `position` 都是工程数据；生成时不要省略，也不要全部写成 `0,0`。
- 使用内置组件时，`components` 可以留空或只放自定义组件；导入时会自动补齐内置定义及嵌套依赖。
- 如果工程里已经有同 ID 的 `builtin.*` 旧副本，导入时会被替换成当前内置实现。
- 自定义组件的 ID 不要以 `builtin.` 开头。

### 6.2 内置组件目录

连接时使用**输入 / 输出 id**；括号内是界面显示标签。

#### 基础 / 滤波 / 测量

| componentId                    | 名称                    | 输入                               | 输出                                                                                                                                                  | 主要参数                                                                                             |
| ------------------------------ | ----------------------- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `builtin.diansai-sogi`         | SOGI 正交信号发生器     | `u`（u）、`freq`（频率，**必需**） | `alpha`（α）、`beta`（β）                                                                                                                             | 无                                                                                                   |
| `builtin.diansai-soft-start`   | 软启动                  | `in1`（目标值）                    | `out1`（软启动输出）                                                                                                                                  | `step=0.01`、`start=0`                                                                               |
| `builtin.diansai-sliding`      | 滑动平均滤波（5点）     | `in1`（x）                         | `out1`（y）                                                                                                                                           | `initial=0`、`out_min=-1e6`、`out_max=1e6`                                                           |
| `builtin.diansai-kalman`       | Kalman 滤波             | `in1`（测量值）                    | `out1`（滤波值）                                                                                                                                      | `Q=1e-4`、`R=0.01`、`out_min=-1e6`、`out_max=1e6`、`initial_value=0`                                 |
| `builtin.diansai-harmonic`     | 谐波抑制滤波（2/3/5次） | `in1`（x）                         | `out1`（y）                                                                                                                                           | `gain_2=1`、`gain_3=1`、`gain_5=1`、`grid_freq=50`、`out_min=-1e6`、`out_max=1e6`、`initial_value=0` |
| `builtin.diansai-spll`         | SOGI 单相锁相环         | `in1`（u）                         | `out1`（fo/Hz）、`out2`（θ/rad）、`out3`（sin）、`out4`（cos）、`out5`（u_Q）、`out6`（u_D）                                                          | `grid_freq=50`、`omega_n=125.663704`、`zeta=0.707`                                                   |
| `builtin.diansai-sin-analyzer` | 正弦分析器              | `in1`（采样值）                    | `out1`（rms）、`out2`（freq）、`out3`（amplitude）、`out4`（theta）、`out5`（rms_total）、`out6`（dc_offset）、`out7`（data_ready）、`out8`（locked） | `grid_freq=50`、`min_freq=45`、`max_freq=55`、`zcd_threshold=0.01`                                   |
| `builtin.diansai-power-meter`  | 单相功率计              | `in1`（v）、`in2`（i）             | `out1`（P）、`out2`（Q）、`out3`（S）、`out4`（PF）、`out5`（Vrms）、`out6`（Irms）、`out7`（freq）、`out8`（data_ready）、`out9`（locked）           | `grid_freq=50`、`min_freq=45`、`max_freq=55`                                                         |
| `builtin.diansai-dc-meter`     | DC Meter 直流测量       | `in1`（采样值）                    | `out1`（average）、`out2`（ripple）、`out3`（min_value）、`out4`（max_value）、`out5`（data_ready）                                                   | `window_size=1000`；0 表示无限窗口                                                                   |

`builtin.diansai-sin-analyzer.out7`、`power-meter.out8` 是单 tick 触发脉冲；`dc-meter.out5` 在 `window_size>0` 时也是单 tick 触发脉冲，在 `window_size=0`（无限窗口）时保持高电平。上述触发输出为 `trigger` 类型，可以直接接组件 / 元件的 `__trigger` 或布尔使能输入；`sin-analyzer.out8` / `power-meter.out9` 的 `locked` 为 `bool`，其余端口按 `number` 处理。内置组件内部块的旧参数已迁移到统一的 `inputValues`。

#### 控制器

| componentId            | 名称            | 输入                                                                       | 输出                                      | 主要参数                                                                     |
| ---------------------- | --------------- | -------------------------------------------------------------------------- | ----------------------------------------- | ---------------------------------------------------------------------------- |
| `builtin.diansai-p`    | P 控制器        | `r`、`y`                                                                   | `u`                                       | `kp=1`、`out_min=-10`、`out_max=10`                                          |
| `builtin.diansai-pi`   | PI 控制器       | `r`、`y`                                                                   | `u`                                       | `kp=1`、`ki=50`、`out_min=-10`、`out_max=10`、`initial_output=0`             |
| `builtin.diansai-pd`   | PD 控制器       | `r`、`y`                                                                   | `u`                                       | `kp=1`、`kd=0.001`、`out_min=-10`、`out_max=10`、`initial_output=0`          |
| `builtin.diansai-pid`  | PID 控制器      | `r`、`y`                                                                   | `u`                                       | `kp=1`、`ki=50`、`kd=0.001`、`out_min=-10`、`out_max=10`、`initial_output=0` |
| `builtin.diansai-pr`   | PR 控制器       | `r`、`y`                                                                   | `u`                                       | `kp=1`、`kr=100`、`f0=50`、`out_min=-10`、`out_max=10`                       |
| `builtin.diansai-qpr`  | QPR 控制器      | `r`、`y`                                                                   | `u`                                       | `kp=1`、`kr=100`、`f0=50`、`wc=5`、`out_min=-10`、`out_max=10`               |
| `builtin.diansai-mppt` | MPPT 扰动观察法 | `v`（输入电压）、`i`（输入电流）                                           | `d`（占空比）                             | `step=0.01`、`min_duty=0`、`max_duty=1`、`period=1000`                       |
| `builtin.diansai-spwm` | SPWM 调制器     | `amp`（调制比 0~1）、`freq`（输出频率 Hz）、`phase?`（外部相位 rad，可选） | `duty`（占空比）、`theta`（本拍相位 rad） | `pwm_freq=20000`、`phase_sync=false`                                         |

`builtin.diansai-spwm` 对齐模板 `control/ac/spwm`，是纯调制器，不包含测量与控制器：

- 每个 PWM 周期调用一次；仿真中工程 `tickRate` 应与 `pwm_freq` 一致（默认都是 `20000`）。
- 调制公式：`duty = clamp(0.5 + 0.5 * amp * Sin_Lut_Get(theta), 0.02, 0.98)`；`amp` 内部限幅到 `[0, 1]`，对应 `SPWM_Set_Amplitude`。
- `freq` 对应 `SPWM_Set_Frequency`：每拍更新 `delta = 2π * freq / pwm_freq`。
- 默认使用内部相位累加器：每拍输出当前 `theta` 后推进 `delta`，超过 `2π` 时减去 `2π`。
- `phase_sync=true` 时每拍把 `phase` 输入归一化到 `[0, 2π)` 后作为本拍相位，对应 `SPWM_Set_Phase`；此时应连接 `phase` 输入，若未连接按 0 处理（该端口在定义中为可选，不连接不会报错）。默认 `phase_sync=false` 时 `phase` 可省略。
- 典型组合：`Sin_Analyzer -> PI / QPR -> amp`；并网时 `SPLL -> phase`（打开 `phase_sync`）并可将 `SPLL.fo -> freq`。输出 `duty` 可直接接全桥 / 半桥功率级的 `d` 输入。

#### 功率级

| componentId                              | 名称                     | 输入                        | 输出                                                | 主要参数                                                                                              |
| ---------------------------------------- | ------------------------ | --------------------------- | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `builtin.diansai-half-bridge-buck`       | 半桥 Buck 开关电路       | `d`（占空比）、`vin`（Vin） | `v_out`、`i_L`、`i_C`、`i_load`、`i_in`             | `L=1e-4`、`C=4.7e-4`、`dead_time=0.5`（µs）、`fsw=20000`、`R=10`、`no_load=false`、`iL0=0`、`vout0=0` |
| `builtin.diansai-half-bridge-boost`      | 半桥 Boost 开关电路      | `d`、`vin`                  | `v_out`、`i_L`、`i_C`、`i_load`、`i_in`             | `L=2.2e-4`、`C=4.7e-4`、`dead_time=0.5`、`fsw=20000`、`R=50`、`no_load=false`、`iL0=0`、`vout0=0`     |
| `builtin.diansai-four-switch-buck-boost` | 四管 Buck-Boost 开关电路 | `d`、`vin`                  | `v_out`、`i_L`、`i_C`、`i_load`、`i_in`             | `L=2.2e-4`、`C=4.7e-4`、`dead_time=0.5`、`fsw=20000`、`R=50`、`no_load=false`、`iL0=0`、`vout0=0`     |
| `builtin.diansai-full-bridge-inverter`   | 全桥单相逆变开关电路     | `d`（0.5 为零输出）、`vin`  | `v_out`、`i_L`、`i_C`、`i_load`、`i_in`、`v_bridge` | `L=0.002`、`C=1e-5`、`dead_time=0.5`、`fsw=20000`、`R=12`、`no_load=false`、`iL0=0`、`vout0=0`        |

功率级注意事项：

- 使用平均开关模型，`fsw` 只参与死区占空比折算，不产生 PWM 纹波。
- 空载请勾选 `no_load=true`，不要用超大 `R` 代替；非空载 `R=0` 是短路，可能产生非有限值。
- 空载理想 LC 无阻尼，Buck 可能围绕 `d·Vin` 振荡，Boost / Buck-Boost 可能持续爬升，这是模型特性。
- 输出电压是电容电压；`i_C` 是电容电流；`i_load = v_out / R`（空载为 0）。

### 6.3 自定义组件定义

自定义组件必须完整写在 `components` 中：

```json
{
  "id": "ex.scale",
  "name": "比例环节",
  "description": "y = k · u",
  "inputs": [{ "id": "in1", "label": "u" }],
  "outputs": [{ "id": "out1", "label": "y" }],
  "params": [{ "id": "k", "label": "增益 K", "kind": "number", "defaultValue": 2, "step": 0.1 }],
  "blocks": [
    {
      "id": "in",
      "type": "componentInput",
      "name": "输入 in1",
      "position": { "x": 0, "y": 0 },
      "params": { "portId": "in1" }
    },
    {
      "id": "gain",
      "type": "gain",
      "name": "增益",
      "position": { "x": 220, "y": 0 },
      "params": { "k": { "$param": "k" } }
    },
    {
      "id": "out",
      "type": "componentOutput",
      "name": "输出 out1",
      "position": { "x": 440, "y": 0 },
      "params": { "portId": "out1" }
    },
    {
      "id": "k-src",
      "type": "componentParam",
      "name": "参数 k",
      "position": { "x": 0, "y": 180 },
      "params": { "paramId": "k" }
    }
  ],
  "connections": [
    {
      "id": "c1",
      "from": { "blockId": "in", "port": "y" },
      "to": { "blockId": "gain", "port": "u" }
    },
    {
      "id": "c2",
      "from": { "blockId": "gain", "port": "y" },
      "to": { "blockId": "out", "port": "u" }
    }
  ]
}
```

组件定义规则：

- `inputs` / `outputs` 中每个接口都必须在内部图里有一个对应的 `componentInput` / `componentOutput` 接口块，且只能有一个。
- `inputs` / `outputs` 端口可声明 `kind: "number" | "bool" | "trigger"`（缺省 `"number"`）；`bool` / `trigger` 端口按对应信号语义传播和着色，其输入 `inputValues` 只能是 `0` 或 `1`。
- 每个 `params` 项都必须在内部图里有一个 `componentParam` 源块，且 `paramId` 匹配。
- 接口块的 `portId` 必须匹配组件接口 id。
- 内部元件参数绑定组件参数用 `{ "$param": "参数id" }`；该写法只能出现在组件定义内部。
- 组件内部不支持 `scope` 与 `probe`（示波器 / 数显笔只能在顶层）。
- 嵌套组件必须在同一工程的 `components` 中，或使用可自动补齐的内置组件。
- 组件定义不能直接声明保留系统端口名 `__trigger` / `__done`；触发输入 `__trigger`、条件性完成输出 `__done` 只存在于组件实例上，由引擎自动附加。
- 组件实例必须连接所有必需输入，或在实例 `inputValues` 中提供设定值；定义中标记 `optional: true` 的输入可以省略，未连接时内部读到 0。
- `componentInput` 接口块的 `in` 输入由外部实例连线在展开时自动接入，不需要也不应在组件定义内部连接；`componentOutput` 接口块的 `u` 输入必须在组件内部连接。

---

## 7. 函数库与面向对象函数对象

> **性能约定（重要）：内置能力尽量使用函数库而非组件库。** 内置组件在编译时展开为内部基础块图，每 tick 都要按拓扑序执行其中所有块（例如 SOGI 约 41 块、功率计约 99 块）；内置函数对象是单个 `functionCall` 节点，每 tick 只调用一次对应的 JS 方法，运行时块数、连线数、拓扑排序与调度开销都显著更低，仿真速度更快。因此 21 个内置算法（SOGI、软启动、滑动平均、Kalman、谐波抑制、SPLL、正弦分析器、单相功率计、DC Meter、MPPT、SPWM、P / PI / PD / PID / PR / QPR 与四种功率级）在能力等价时一律优先用 `functionCall` + `builtin.module.*`，除非用户明确要求使用组件 / 组件编辑器内部结构，或需要自定义内部图。

函数库以「函数对象模块」为单位。一个模块是一段 JS 源码，导出一个方法对象；**每个模块必须提供特殊固定钩子 `init` 与 getter（默认名 `get`）**，其余导出函数是与 template 一一对应的普通方法：

```js
function init(step) {
  this.step = step
  this.count = 0
} // 特殊固定钩子：对象实例创建 / 仿真复位时自动调用

function bump() {
  this.count += this.step
  return { y: this.count }
} // 普通 template 方法：签名与返回语义与 template 一致

function get() {
  return { count: this.count }
} // 特殊固定钩子 getter：只读返回内部状态快照

module.exports = { init, bump, get }
```

画布上的 `functionCall` 节点只调用一个导出方法或特殊 getter。其 `params` 写 `moduleId`、`method`、`instanceId`；`instanceId` 缺省或为空字符串时按 `default` 处理。模块实例由 `moduleId + instanceId`（在同一图作用域内）标识，同一实例的多个调用节点通过 `this` / 闭包共享状态；每个组件实例内部会创建独立的模块实例。对象创建或仿真复位时自动调用一次 `init(...)`，参数按 `module.params` 顺序从 `functionInstances.initArgs` 读取，缺失时使用参数默认值。源码中可读取运行环境注入的 `this.tickRate` 与 `this.dt`。

- **普通方法严格对齐 template**：`method` 的输入参数、行为与是否返回值都应与 template 函数一致；template 的 `update(...)` 无返回值时，其输出端口应为空（不要为了暴露内部变量擅自给它加返回值）。
- **参数只在 init 时固定**：初始化配置（`kp`、`ki`、`kd`、`out_min`、`out_max`、`f0`、`wc`、初始值等）只通过 `functionInstances.initArgs` / `module.params` 传给 `init`，修改后需复位或重新创建实例生效。**不提供运行中动态 setter**（`setGains`、`setOutput`、`setFrequency` 等已从内置模块移除；旧工程调用会报方法不存在并提示在实例初始化参数中修改）。运行时输入仅限 template 算法实际接收的输入端口。
- **特殊固定钩子**：`init` 不进入 `methods`、不作为画布节点；getter 也不放进普通 `methods`，而由模块的 `getter` 元数据声明，画布上使用带 `getter` 标记的特殊样式节点。每一调用节点放置一次；同 tick 需要“更新后读取”时，用触发作用域连线保证顺序（见下文）。
- **触发作用域**：`functionCall` 节点与所有可执行节点一致——未接 `__trigger` 时位于根作用域、每 tick 执行且没有 `__done`；接入 `__trigger` 后成为触发作用域节点并获得 `__done`（本 tick 实际执行时为 1，冻结时为 0）。`update.__done → getter.__trigger` 可保证同 tick 更新后读取（此时 `update` 自身必须已接入 `__trigger`，例如由 `triggerClock` 或上游 `__done` 触发；根作用域节点不提供 `__done`）。冻结时不调用方法、不读取输入，实例状态与数据输出保持，`dataReady` 等 trigger 输出清零。
- **template 的 dataReady 类函数**：按 template 对应函数行为实现（例如读取并清除内部就绪标志），作为普通 `methods` 项声明，但输出端口 `kind: "trigger"`（即使 JS 返回 `0/1` 或布尔）。一个调用节点的输出扇出到多个下游时只执行一次（下游共享同一触发脉冲）；需要多次调用就放置多个调用节点。示例：`sin-analyzer` / `power-meter` / `dc-meter` 的 `update` 不再返回 `data_ready`，而是提供单独的 `dataReady()` 方法读取并清零标志。`data_ready` 是函数体内部为 `dataReady()` 提供的特殊就绪变量，**不允许通用 getter 读取或声明 `data_ready` 字段**：内置模块的 `get()` 与 getter 元数据均不包含它，运行时在解析 getter 字段时会过滤该字段，工程校验与函数对象对话框也会报错拒绝。

### 7.1 内置函数对象

内置模块 `moduleId` 以 `builtin.module.` 开头，引用时 `functionModules` 可省略（导入时自动补齐）：

| moduleId                                | 名称                     | 库     | init 参数                                                                                            | 普通 template 方法（输入 → 输出）                                                                                                                                      | 特殊 getter 字段（`get()`）                                                     |
| --------------------------------------- | ------------------------ | ------ | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `builtin.module.sogi`                   | SOGI 正交信号发生器      | 基础   | 无                                                                                                   | `update(u, freq)` → `alpha`、`beta`；`reset()`                                                                                                                         | `alpha`、`beta`                                                                 |
| `builtin.module.soft-start`             | 软启动                   | 基础   | `step=0.01`、`start=0`                                                                               | `update(target)` → `out`；`reset()` → `out`                                                                                                                            | `out`                                                                           |
| `builtin.module.sliding`                | 滑动平均滤波（5点）      | 滤波   | `initial=0`、`out_min=-1e6`、`out_max=1e6`                                                           | `step(x)` → `y`；`reset(initial)` → `y`                                                                                                                                | `out`                                                                           |
| `builtin.module.kalman`                 | Kalman 滤波              | 滤波   | `Q=1e-4`、`R=0.01`、`out_min=-1e6`、`out_max=1e6`、`initial_value=0`                                 | `update(x)` → `y`；`reset()` → `y`                                                                                                                                     | `out`、`p`                                                                      |
| `builtin.module.harmonic`               | 谐波抑制滤波（2/3/5次）  | 滤波   | `gain_2=1`、`gain_3=1`、`gain_5=1`、`grid_freq=50`、`out_min=-1e6`、`out_max=1e6`、`initial_value=0` | `update(x)` → `y`；`reset()` → `y`                                                                                                                                     | `out`                                                                           |
| `builtin.module.spll`                   | SOGI 单相锁相环          | 测量   | `grid_freq=50`、`omega_n=125.663704`、`zeta=0.707`                                                   | `update(u)` → `fo`、`theta`、`sin`、`cos`、`u_Q`、`u_D`；`reset()`                                                                                                     | `fo`、`theta`、`sin`、`cos`、`u_Q`、`u_D`                                       |
| `builtin.module.sin-analyzer`           | 正弦分析器               | 测量   | `grid_freq=50`、`min_freq=45`、`max_freq=55`、`zcd_threshold=0.01`                                   | `update(sample)` → `rms`、`freq`、`amplitude`、`theta`、`rms_total`、`dc_offset`、`locked`（bool）；`reset()`；`dataReady()` → `data_ready`（trigger，读取并清除标志） | `rms`、`freq`、`amplitude`、`theta`、`rms_total`、`dc_offset`、`locked`（bool） |
| `builtin.module.power-meter`            | 单相功率计               | 测量   | `grid_freq=50`、`min_freq=45`、`max_freq=55`                                                         | `update(v, i)` → `P`、`Q`、`S`、`PF`、`Vrms`、`Irms`、`freq`、`locked`（bool）；`reset()`；`dataReady()` → `data_ready`（trigger，读取并清除标志）                     | `P`、`Q`、`S`、`PF`、`Vrms`、`Irms`、`freq`、`locked`（bool）                   |
| `builtin.module.dc-meter`               | DC Meter 直流测量        | 测量   | `window_size=1000`（0 表示无限窗口）                                                                 | `update(sample)` → `average`、`ripple`、`min_value`、`max_value`；`reset()`；`dataReady()` → `data_ready`（trigger，读取并清除标志）                                   | `average`、`ripple`、`min_value`、`max_value`                                   |
| `builtin.module.mppt`                   | MPPT 扰动观察法          | 控制器 | `step=0.01`、`min_duty=0`、`max_duty=1`、`period=1000`                                               | `update(v, i)` → `d`；`reset()` → `d`                                                                                                                                  | `duty`                                                                          |
| `builtin.module.spwm`                   | SPWM 调制器              | 控制器 | `pwm_freq=20000`、`phase_sync=false`                                                                 | `update(amp, freq, phase?)` → `duty`、`theta`；`reset()`                                                                                                               | `duty`、`theta`                                                                 |
| `builtin.module.p`                      | P 控制器                 | 控制器 | `kp=1`、`out_min=-10`、`out_max=10`                                                                  | `update(now, target)` → `u`                                                                                                                                            | `output`                                                                        |
| `builtin.module.pi`                     | PI 控制器                | 控制器 | `kp=1`、`ki=50`、`out_min=-10`、`out_max=10`、`initial_output=0`                                     | `update(now, target)` → `u`；`reset(initial_output)` → `u`                                                                                                             | `output`、`previousError`                                                       |
| `builtin.module.pd`                     | PD 控制器                | 控制器 | `kp=1`、`kd=0.001`、`out_min=-10`、`out_max=10`、`initial_output=0`                                  | `update(now, target)` → `u`；`reset(initial_output)` → `u`                                                                                                             | `output`、`previousError`                                                       |
| `builtin.module.pid`                    | PID 控制器               | 控制器 | `kp=1`、`ki=50`、`kd=0.001`、`out_min=-10`、`out_max=10`、`initial_output=0`                         | `update(now, target)` → `u`；`reset(initial_output)` → `u`                                                                                                             | `output`、`previousError`                                                       |
| `builtin.module.pr`                     | PR 控制器                | 控制器 | `kp=1`、`kr=100`、`f0=50`、`out_min=-10`、`out_max=10`                                               | `update(now, target)` → `u`；`reset()`                                                                                                                                 | `output`                                                                        |
| `builtin.module.qpr`                    | QPR 控制器               | 控制器 | `kp=1`、`kr=100`、`f0=50`、`wc=5`、`out_min=-10`、`out_max=10`、`initial_output=0`                   | `update(now, target)` → `u`；`reset(initial_output)` → `u`                                                                                                             | `output`、`error`、`resonance`                                                  |
| `builtin.module.half-bridge-buck`       | 半桥 Buck 开关电路       | 功率级 | `L=1e-4`、`C=4.7e-4`、`dead_time=0.5`、`fsw=20000`、`R=10`、`no_load=false`、`iL0=0`、`vout0=0`      | `update(d, vin)` → `v_out`、`i_L`、`i_C`、`i_load`、`i_in`；`reset()`                                                                                                  | `v_out`、`i_L`、`i_load`、`loss`                                                |
| `builtin.module.half-bridge-boost`      | 半桥 Boost 开关电路      | 功率级 | `L=2.2e-4`、`C=4.7e-4`、`dead_time=0.5`、`fsw=20000`、`R=50`、`no_load=false`、`iL0=0`、`vout0=0`    | `update(d, vin)` → `v_out`、`i_L`、`i_C`、`i_load`、`i_in`；`reset()`                                                                                                  | `v_out`、`i_L`、`i_load`、`loss`                                                |
| `builtin.module.four-switch-buck-boost` | 四管 Buck-Boost 开关电路 | 功率级 | `L=2.2e-4`、`C=4.7e-4`、`dead_time=0.5`、`fsw=20000`、`R=50`、`no_load=false`、`iL0=0`、`vout0=0`    | `update(d, vin)` → `v_out`、`i_L`、`i_C`、`i_load`、`i_in`；`reset()`                                                                                                  | `v_out`、`i_L`、`i_load`、`loss`                                                |
| `builtin.module.full-bridge-inverter`   | 全桥单相逆变开关电路     | 功率级 | `L=2e-3`、`C=1e-5`、`dead_time=0.5`、`fsw=20000`、`R=12`、`no_load=false`、`iL0=0`、`vout0=0`        | `update(d, vin)` → `v_out`、`i_L`、`i_C`、`i_load`、`i_in`、`v_bridge`；`reset()`                                                                                      | `v_out`、`i_L`、`i_load`、`loss`                                                |

> 内置模块不再提供 `setGains`、`setOutput`、`setFrequency`、`getOutput` 等 template 中不存在的动态 setter / getter；初始化参数请在 `functionInstances.initArgs` 中配置，读取内部状态请使用特殊 getter 调用节点。

函数调用块形状（输入端口 id 等于方法输入 id，按 `inputs` 顺序映射为实参；输出 id 等于返回值对象键）：

```json
{
  "id": "pid-update",
  "type": "functionCall",
  "name": "PID 控制器 · 更新",
  "position": { "x": 320, "y": 180 },
  "params": {
    "moduleId": "builtin.module.pid",
    "method": "update",
    "instanceId": "default"
  }
}
```

- 方法输入未连接时可用 `inputValues` 设定常数；所有非可选输入必须连接或提供设定值；声明为 `optional: true` 的输入未连接时实参按 0 传入。
- 返回值可为对象（按输出 id 写端口，未返回的键保持上次值）、数组（按输出顺序）、标量（仅单输出）或 `undefined`（纯副作用调用，输出保持）。普通方法的 `outputs` 必须与 template 实际返回一致：无返回值的 `update` 不声明输出端口。
- **getter 调用节点（特殊固定钩子）**：`params.method` 写模块 `getter.name`（默认 `get`），`params.outputs` 是选中的字段 id 数组（缺省时默认选择第一个字段；保存工程 JSON 时保留选择）。只有选中字段生成输出端口，并按模块 `getter.fields` 定义顺序排列；支持的字段 `kind` 为 `number` / `bool` / `trigger`。getter 返回内部状态快照，不改变实例状态；字段缺失或为 `null` 时输出 0。取消已连接字段时界面会自动断开其输出连线。
- 函数调用节点自动带可选触发输入 `__trigger`，并遵循 3.1 节作用域规则：未连接时位于根作用域、每 tick 调用且没有 `__done`；连接后成为触发作用域节点并获得系统输出 `__done`（本 tick 实际执行时为 1，冻结时为 0）。冻结时不调用方法、不读取输入，实例状态与数据输出保持，`kind: "trigger"` 输出清零。
- `dataReady()` 等方法按 template 语义读取并清除标志，其 `kind: "trigger"` 输出可直接接任意元件 / 组件 / 函数调用节点的 `__trigger` 或布尔使能输入；一个调用节点的输出扇出到多个下游时只执行一次，需要多次调用请放置多个节点。
- 同一实例的 update 与 getter 需要“更新后同 tick 读取”时：让 update 接入 `__trigger`（例如 `triggerClock.trig → update.__trigger`，period=1 可每 tick 执行），再连 `update.__done → getter.__trigger`；根作用域节点没有 `__done`，不能直接作为作用域上游。多个 getter 节点共享 `instanceId` 时读取同一对象实例，不同 `instanceId` 相互隔离。
- 一个节点只有一个函数体；需要多个方法时放置多个调用节点，共享同一 `instanceId` 即可共享同一个对象实例；同 tick 调用顺序由触发作用域链（`__done → __trigger`）或数据依赖决定，没有依赖时保持确定性拓扑序。
- 方法内部递归、互递归按普通 JS 调用栈完成，不推进 tick；画布上的数据 / bool 回环读取上一 tick 快照，至少延迟一拍；触发回边不允许。JS 方法执行期间不会同步重入组件调度器。

### 7.2 自定义函数对象定义

函数对象模块定义放在工程 `functionModules` 中（内置 `builtin.module.*` 可省略），块参数只存引用与实例 id：

```json
{
  "version": 1,
  "meta": {
    "name": "函数对象示例",
    "createdAt": "2026-12-15T00:00:00.000Z",
    "updatedAt": "2026-12-15T00:00:00.000Z"
  },
  "global": { "tickRate": 20000, "mode": "realtime" },
  "blocks": [
    {
      "id": "src",
      "type": "constant",
      "name": "输入",
      "position": { "x": 80, "y": 160 },
      "params": { "value": 2 },
      "constexpr": true
    },
    {
      "id": "clk",
      "type": "triggerClock",
      "name": "每 tick 触发",
      "position": { "x": 80, "y": 280 },
      "params": { "period": 1, "offset": 0 }
    },
    {
      "id": "call",
      "type": "functionCall",
      "name": "计数器 · 累加",
      "position": { "x": 320, "y": 160 },
      "params": { "moduleId": "module.counter", "method": "step", "instanceId": "default" }
    },
    {
      "id": "get",
      "type": "functionCall",
      "name": "计数器 · 读取状态",
      "position": { "x": 320, "y": 360 },
      "params": {
        "moduleId": "module.counter",
        "method": "get",
        "instanceId": "default",
        "outputs": ["count"]
      }
    },
    {
      "id": "scope",
      "type": "scope",
      "name": "示波器",
      "position": { "x": 620, "y": 160 },
      "params": { "bufferSize": 100000, "timeWindow": 0.02 }
    }
  ],
  "connections": [
    {
      "id": "c0",
      "from": { "blockId": "clk", "port": "trig" },
      "to": { "blockId": "call", "port": "__trigger" }
    },
    {
      "id": "c1",
      "from": { "blockId": "src", "port": "v" },
      "to": { "blockId": "call", "port": "x" }
    },
    {
      "id": "c2",
      "from": { "blockId": "call", "port": "y" },
      "to": { "blockId": "scope", "port": "ch1" }
    },
    {
      "id": "c3",
      "from": { "blockId": "call", "port": "__done" },
      "to": { "blockId": "get", "port": "__trigger" }
    },
    {
      "id": "c4",
      "from": { "blockId": "get", "port": "count" },
      "to": { "blockId": "scope", "port": "ch2" }
    }
  ],
  "components": [],
  "functionModules": [
    {
      "id": "module.counter",
      "name": "计数器",
      "description": "每次触发累加",
      "libraryId": "local",
      "libraryName": "本地函数",
      "source": "function init() { this.count = 0 }\nfunction step(x) { this.count += x; return { y: this.count } }\nfunction get() { return { count: this.count } }\nmodule.exports = { init, step, get }",
      "params": [],
      "methods": [
        {
          "name": "step",
          "label": "累加",
          "inputs": [{ "id": "x", "label": "x" }],
          "outputs": [{ "id": "y", "label": "y", "kind": "number" }]
        }
      ],
      "getter": {
        "name": "get",
        "label": "读取状态",
        "fields": [{ "id": "count", "label": "计数", "kind": "number" }]
      }
    }
  ],
  "functionInstances": []
}
```

字段规则：

| 字段 / 结构                                            | 规则                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `functionModules[].id`                                 | 在 `functionModules` 中唯一；自定义不要以 `builtin.` 开头；源码不能为空。                                                                                                                                                                                                                                                                                                                                                                                                      |
| `functionModules[].source`                             | JS 源码；通过 `module.exports`（或直接 `return` 对象）导出方法对象。不能使用 `import` / `require` / DOM；可使用 `Math` 等内置对象。**必须导出 `init(...)` 和 getter 同名函数**（默认 `get`）：`init` 自动调用，getter 只读返回内部状态快照，其余导出函数是与 template 对齐的普通方法。`this` 绑定到对象实例，可使用注入的 `this.tickRate` / `this.dt`。                                                                                                                        |
| `functionModules[].params`                             | `init` 参数描述数组，元素同组件参数 `{id,label,kind,defaultValue,unit?,min?,max?,step?}`；顺序即传给 `init` 的实参顺序；参数 `id` 唯一且不能叫 `componentId` / `functionDefinition`。初始化参数只在创建 / 复位时固定，不提供动态 setter。                                                                                                                                                                                                                                      |
| `functionModules[].methods[]`                          | `{name,label?,description?,inputs,outputs}`；`name` 是普通 template 导出函数名，不能是 `init` 或 getter 名，模块内唯一；签名与返回语义需与 template 一致（无返回值则 `outputs` 为空）；`inputs` 按顺序映射为实参并按端口 id 接线（可设 `optional: true`，未连接时实参为 0）；`outputs` 按 id 映射返回值，`kind` 可选 `number/bool/trigger`（`dataReady` 等返回 0/1 的触发方法必须声明 `trigger`）。同一方法内端口 id 唯一，接口不能使用保留系统端口名 `__trigger` / `__done`。 |
| `functionModules[].getter`                             | 强制特殊固定钩子元数据：`{name,label?,description?,fields:[{id,label?,unit?,kind?}]}`。`name` 默认 `"get"`，必须是合法 JS 标识符且对应源码导出的 getter 函数；`fields` 声明可读取内部状态字段，`id` 唯一且不能用保留系统端口名，`kind` 可为 `number`（缺省）/`bool`/`trigger`。旧工程缺少 `getter` 时校验给出警告且该模块没有可用 getter 节点；新工程必须提供。                                                                                                                |
| `functionModules[].methods[]` 未列出但源码中存在的函数 | 仍可在 JS 内部通过 `this.other()` 或闭包调用，只是不能在画布上直接放置调用节点。                                                                                                                                                                                                                                                                                                                                                                                               |
| `functionInstances[]`                                  | `{id, moduleId, initArgs}`；`id` 对应 `functionCall.params.instanceId`，`moduleId` 对应 `params.moduleId`；`initArgs` 按模块参数 id 覆盖默认值，用于创建 / 复位实例时自动调用 `init`，未提供的参数使用默认值。修改初始化参数后需重新编译或复位生效。                                                                                                                                                                                                                           |

### 7.3 旧 `userFunction` 兼容

旧工程的 `type: "userFunction"` 块（`functionDefinition` + `bindings` 的 update/trigger/init/reset 模型）仍可加载运行，但新工程、内置库与 AI 生成应使用 `functionCall` + `functionModules` 的面向对象模型。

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

- 控制器组件自带误差求和，接 `r` 与 `y` 即可，不要在外面重复相减。
- 如果使用自定义控制器，用 `sum` 的 `signs: [1, -1, 0, 0]` 计算误差，再进入控制器。
- 数据 / bool 反馈环直接连线即可：引擎自动把成环的回边作为上一 tick 快照读取，不会产生代数环；**不要为了“断开反馈环”而额外插入 `unitDelay`**，否则会多出一拍相位滞后。只有算法确实需要一拍延迟（例如测量延迟一拍、保存上一拍误差）时才显式使用 `unitDelay`。

### 8.4 级联 / 离散控制

- 外环输出作为内环参考。
- 需要固定采样周期时，用 `triggerClock`（或组件 `data_ready` 输出 / 函数 `dataReady()` 方法的 trigger 输出）接组件 / 元件的 `__trigger`，让整个控制子系统按触发执行；需要多个节点同 tick 顺序执行时，用 `A.__done → B.__trigger` 串链。
- 调参或验证中间量时，可在关键信号（如 `v_out`、误差、占空比）上并联数显笔 `probe`，直接读取实时值与最小 / 最大 / 平均 / RMS；数显笔高阻只读，不影响控制环或数据流。
- 触发信号为 `>= 0.5` 时有效；周期脉冲由 `triggerClock` 产生，单 tick 边沿脉冲由 `triggerOut(mode="rising")` 产生，启动脉冲由 `triggerStart` 产生。

### 8.5 功率级

- Buck / Boost / Buck-Boost：`d` 为占空比，`vin` 为输入电压；`v_out` 为电容电压。
- 全桥单相逆变：`d=0.5` 为零输出；`d` 偏离 0.5 产生桥臂电压。
- 先给 `iL0` / `vout0` 合理初值，避免启动冲击。
- 空载用 `no_load=true`；不要用极大 `R` 或 `R=0`。
- 死区由 `dead_time`（µs）与 `fsw` 折算；`fsw` 不生成纹波。

### 8.6 常数与 constexpr

- 常量源（`constant`）自动按 constexpr 折叠，不需要手动处理。
- 其他块只有在输入全是常数时才建议标记 constexpr；普通仿真不需要标记。
- 时钟、积分器、延迟、滤波器、控制器不要标记 constexpr。

### 8.7 可读性：控制回路必须组件化（硬性验收项）

> 本节使用「必须」「不得」描述验收条件，不是风格建议。生成 AI 必须在输出前逐条自检；任一条不满足，就必须重写工程，而不是输出一个“能跑但扁平”的版本。

为什么：评审者先看顶层画布。顶层摊满误差求和、PI / QPR、滤波、限幅和反馈线时，即使仿真能跑，也会被视为不可维护、不可复用。组件化不是美化，而是模型结构的一部分。

#### 8.7.1 触发条件（满足任一即必须重构）

- 同一层画布块数超过 12；
- 同一层闭环子系统超过 2 个（按强连通反馈组判断；多环系统可能有多条反馈线，不要只数连线）；
- 出现两个及以上控制器 / 滤波 / 限幅 / 误差求和组合；
- 同一条反馈信号在顶层分叉到 3 处以上。

交叉连线按需保留：必要的交叉不算违规，不要为了消除交叉而强行改拓扑；只有当交叉导致信号流向无法辨认时，才优先用组件封装改善。

#### 8.7.2 强制规则

1. **控制器必须封装（内置优先函数对象）**：PI / P / QPR、误差求和、控制滤波、限幅 / 抗饱和、前馈、状态机等控制内部块，不得直接出现在顶层；优先使用内置函数对象 `functionCall`（`builtin.module.p/pi/pd/pid/pr/qpr` 等）——单节点即视为已封装且运行更快；其次使用内置组件 `builtin.diansai-*`；自定义控制逻辑才封装为组件。
2. **反馈必须从组件输入进入**：参与闭环计算的测量量（v_out、i_L、转速、位置等）必须连接到控制组件的输入端口（例如 `r`、`y`），不得在顶层展开误差计算。控制器组件接口必须语义化：控制器用 `r` / `y` / `u`，测量或对象用 `u` / `vout` / `iL` 等，禁止用 `in1` / `out1` 掩盖含义。
3. **每个闭环必须对应一个命名组件**：例如「电压外环 PI」「电流内环 QPR」「速度环 PI」；组件内部可以继续嵌套组件。
4. **顶层只允许出现**：信号源、被控对象 / 功率级、控制组件 / 子系统组件、内置函数调用节点（`functionCall`）、示波器 / 数显笔、必要的常量 / 时钟，以及它们之间的连线。顶层不得出现控制器内部算法块（单个 `functionCall` 内置控制器节点不算内部块）。
5. **递归封装直到达标**：触发条件成立时，必须递归封装，直到每一层都满足「块数 ≤ 12、闭环子系统 ≤ 2」。仍不满足时，把整个闭环（控制器 + 对象 + 反馈）封装成子系统组件。
6. **组件内部同样受约束**：不得把混乱从顶层转移到组件内部；组件画布也要按同一标准检查。
7. **组件与函数对象随工程交付**：自定义组件定义必须放入 `components`，内置组件用 `params.componentId` 引用并自动补齐；自定义函数对象必须完整写入 `functionModules`，内置函数对象用 `functionCall` 引用 `builtin.module.*` 并自动补齐。

#### 8.7.3 判定示例

不合格（控制算法和反馈都摊在顶层，必须重写）：

```text
ref ─▶ sum ─▶ PI ─▶ 限幅 ─▶ 对象 ─▶ out
        ▲        ▲                  │
        └────────┴──────────────────┘
```

合格（控制器进入组件，反馈只从组件输入进入）：

```text
ref ─▶ [ 电流环 r / y → u ] ─▶ 对象 ─▶ out
                ▲ y ───────────────────┘
```

最易读（整环封装为子系统，顶层退化为前馈链）：

```text
ref ─▶ [ 电流环子系统 ref → y ] ─▶ out
```

#### 8.7.4 输出前强制自检

- [ ] 顶层仍有 PI / QPR / 误差求和 / 控制滤波 / 限幅等控制内部块 → **重写**。典型违规形态：顶层同时出现误差 `sum`、`Kp`/`Ki` 增益、积分或 `unitDelay`、输出 `saturation`，并用反馈线直接相连。
- [ ] 反馈信号没有进入组件输入，而是在顶层反复分叉 → **重写**。
- [ ] 任一层块数超过 12，或闭环子系统超过 2 → **继续封装后再输出**。
- [ ] 控制器组件端口使用 `in1` / `out1` 等无语义名称 → **改成语义化端口后重写**。
- [ ] 控制层级靠临时拼凑、没有按「电压环 / 电流环 / 速度环」组织 → **重新组织组件结构**。

任一条失败都不得输出工程；必须重新生成 `components` 和 `blocks`，以顶层结构可读为优先。

#### 8.7.5 适用范围与叶子组件豁免

- 上述「块数 / 闭环子系统」阈值用于 **AI 生成的项目层级和控制组合层级**，用来防止把控制回路摊平。
- 组件库中的叶子算法组件（SOGI、SPLL、正弦分析器、功率计、DC Meter、MPPT、功率级，以及内置 PI / QPR 等控制器实现）内部允许超过 12 块或 2 个闭环组；它们已经封装为组件，不要求把内部 DSP / 算法实现拆碎。审查这些组件时看的是：接口语义、内部布局、是否在项目顶层外露。
- 该豁免**不适用于项目顶层**：项目顶层仍必须满足阈值。
- 组件接口节点布局：`componentInput` 放在内部图左侧，`componentOutput` 放在右侧；节点按真实面积计算占位（固定宽 196px，布局与审计按 180px 安全高度计算，实测节点高度上限约 171px），节点不得重叠，边缘间距不小于 16px。建议列间距不小于 120px、行间距不小于 80px、接口列与内部图间距不小于 200px，为导线留出走线通道。

#### 8.7.6 节点布局硬性规则

- 每个块都必须有确定的 `position`；元件、组件、函数实例和组件内部块的坐标都随工程 JSON 保存 / 恢复。
- 同一张图内节点不得重叠；节点边缘间距不小于 16px。布局审计按真实节点足迹（196×180）计算，而不是按中心点或估算小方块。
- 信号流从左到右；反馈线可以回到左侧。组件输入接口应在内部图左侧，输出接口应在右侧。
- 连线由画布自动路由；生成工程时只需保证节点按列排布并留出走线通道，不需要在工程 JSON 中描述走线路径。
- **导线之间的交叉 / 重合不算违规**：不要为了消除导线交叉或重合而强行改拓扑、拉长走线或把画布铺得过大；优先保证元件不重叠、流向可辨认。
- 生成后必须执行：

  ```bash
  npm run sim -- -p <工程.json> --audit-layout --quiet
  ```

  返回 0 表示布局检查通过；返回 1 表示存在重叠、间距过小或组件接口方向错误。该命令离线检查节点矩形，不检查屏幕上的导线路径。

### 8.8 完整闭环示例

下面工程使用内置 PI 与一个增益对象，导入时会自动补齐 PI 组件定义：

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
      "type": "component",
      "name": "PI 控制器",
      "position": { "x": 320, "y": 160 },
      "params": {
        "componentId": "builtin.diansai-pi",
        "kp": 2,
        "ki": 40,
        "out_min": -12,
        "out_max": 12,
        "initial_output": 0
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
      "to": { "blockId": "pi", "port": "r" }
    },
    {
      "id": "c2",
      "from": { "blockId": "plant", "port": "y" },
      "to": { "blockId": "pi", "port": "y" }
    },
    {
      "id": "c3",
      "from": { "blockId": "pi", "port": "u" },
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
  "components": []
}
```

### 8.9 命令行仿真

不启动浏览器也可以运行工程、做批量参数实验并导出数据：

```bash
# 运行 2 秒，导出 CSV
npm run sim -- --project path/to/project.json --seconds 2 --csv out.csv

# 运行固定 tick 数，选择信号
npm run sim -- -p project.json -n 40000 --signal gain.y --csv run.csv

# 参数扫描，导出最终值 JSON
npm run sim -- -p project.json -n 20000 --set pi.kp=2 --set pi.ki=80 --json result.json

# 查看所有可导出的运行时信号
npm run sim -- -p project.json --list-signals

# 布局检查
npm run sim -- -p project.json --audit-layout
```

| 参数                       | 说明                                                                                    |
| -------------------------- | --------------------------------------------------------------------------------------- |
| `--project, -p <文件>`     | 工程 JSON 路径（必需）                                                                  |
| `--ticks, -n <整数>`       | 运行指定 tick 数（与 `--seconds` 二选一；都不写时默认 1 秒）                            |
| `--seconds, -s <秒>`       | 运行指定秒数，按工程 `tickRate` 换算（与 `--ticks` 二选一）                             |
| `--csv <文件>`             | 导出 `tick,time,信号...` CSV                                                            |
| `--json <文件>`            | 导出最终 tick / time / 信号值 JSON                                                      |
| `--signal <blockId.port>`  | 指定信号，可重复；组件内部块用运行时 id（如 `inst::gain.y`）；不能与 `--scope` 同时使用 |
| `--scope <scopeId>`        | 用指定示波器的通道作为默认信号；不能与 `--signal` 同时使用                              |
| `--sample-every <整数>`    | CSV 采样间隔 tick，默认 1                                                               |
| `--set <blockId.param=值>` | 覆盖顶层块 `params` 参数（不改写 `inputValues`），值按 JSON 解析，可重复                |
| `--list-signals`           | 列出所有可导出的运行时块输出后退出                                                      |
| `--audit-layout`           | 检查节点重叠、间距与接口方向后退出                                                      |
| `--quiet`                  | 只输出错误与最终文件信息                                                                |
| `--help, -h`               | 显示帮助并退出                                                                          |

行为约定：

- 命令行固定以 `max` 模式运行，不受实时节拍限制。
- 未指定 `--signal` 时优先使用示波器通道源；工程没有示波器时默认导出顶层基础块输出。
- 信号名是运行时块 id；组件内部块带实例前缀（`inst::inner.port`），先用 `--list-signals` 查看最稳妥。组件实例的对外输出不会以实例 id 出现在运行时信号列表里，推荐把示波器接到组件输出让默认导出自动解析，或使用内部输出别名（如 `inst::out.y`）。
- `--ticks N` 在不设置 `--sample-every` 时 CSV 有 N 行数据（表头另计）；设置 `--sample-every k` 时每 k 个 tick 采样一次，行数约为 `ceil(N/k)`，每个采样点对应执行后的 tick。
- `--set` 只覆盖顶层块的参数；组件实例参数直接用实例块 id 覆盖。
- 运行时出现 NaN / Inf 或块异常会立即停止，并打印元件、端口、tick、输入与参数。
- `--audit-layout` 返回 0 表示布局通过；返回 1 表示存在重叠、间距过小或接口方向问题。
- 批量实验的典型循环：复制工程 JSON → `--set` 改参数 → `--json` / `--csv` 收集结果 → 在脚本里比较。

---

## 9. 导入、校验与常见错误

工程文件说明：

- 工程文件为 UTF-8 JSON（`version: 1`），可带 UTF-8 BOM；单文件上限 20 MB，仅接受 `.json`。
- 界面支持 File System Access API 的浏览器可直接打开 / 保存 / 另存为本地文件；其他浏览器降级为文件选择 + 下载副本。`Ctrl+S` 保存、`Ctrl+Shift+S` 另存为、`Ctrl+O` 打开。
- 编辑后约 1.2s 自动在本机浏览器 IndexedDB 写入草稿（保存成功或撤销回已保存内容会清除当前草稿），并保留上一版自动备份最多 3 份；最近工程最多 8 条（本地副本，不上传服务器）。
- 保存前若检测到绑定文件被其他程序修改，会提示覆盖保存 / 另存为 / 取消；未保存修改在新建 / 打开 / 示例 / 教程前会经过保存 / 不保存 / 取消守卫。
- AI 只需产出标准工程 JSON；`meta.updatedAt` 会在保存时更新，其他字段保持第 2 节契约。

导入步骤：

1. 保存为 `.json`。
2. LoopSong 顶栏「文件」→「打开工程…」。
3. 若编译失败，右侧诊断会列出错误；画布上对应节点显示红色 `!`。
4. 修复后重新导入；参数和拓扑在运行中改动会被锁定或需暂停。

运行错误定位：

- 运行时出现 `NaN` / `±Infinity`，或块函数抛出异常，仿真会立即暂停。
- 工具栏的红色「错误」按钮可打开「工程诊断」；诊断会显示元件名与类型、输出端口、tick / 时间、当时的输入值、参数值，以及可能原因。
- 对应元件节点会标红；组件内部块的错误会把外层组件实例一起标红。
- 常见原因：除以 0、`sqrt` / `ln` 等定义域外运算、数值溢出、反馈发散、旧函数实现抛错，以及函数对象源码解析失败、`init` 初始化失败或方法执行失败。
- `divide` / `mod` 块在分母为 0 时按约定输出 0；如果希望暴露问题，应让后续运算产生非有限值，或改用函数实现并显式抛错。
- 错误发生后模拟器停在当前 tick；修改参数后先点击「复位」再重新运行，避免从半完成的 tick 继续。

内置解析：

- 组件实例的 `componentId` 是 `builtin.*` 时，自动补定义；
- `functionCall` 节点的 `params.moduleId` 是 `builtin.module.*` 时，自动补齐对应内置函数对象模块定义；
- 旧 `userFunction` 块的 `params.functionId` 是内置旧函数 id 时，按兼容路径自动展开；
- 自定义组件 / 自定义函数对象不会被猜测，必须完整提供（组件写入 `components`，函数对象写入 `functionModules`）；
- 如果工程里已有同 ID 的 `builtin.*` 组件或 `builtin.module.*` 函数对象旧副本，导入时会被替换成当前内置实现；
- 导入后再次「保存」会把补齐的内置定义一并写出；如需保持精简，可以手工删除 `components` 中 id 以 `builtin.` 开头的项，以及 `functionModules` 中 id 以 `builtin.` 开头的内置函数对象；下次导入仍会自动补齐。

常见错误：

| 现象 / 诊断                                                            | 原因与修复                                                                                                                                                                                                                                              |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `未知元件类型「xxx」`                                                  | `type` 拼写错误；参考第 5 节。                                                                                                                                                                                                                          |
| `引用的组件不存在`                                                     | 自定义组件的完整定义没有放进 `components`。                                                                                                                                                                                                             |
| `必需输入 xx 未连接`                                                   | 补齐连线或在 `inputValues` 中填写设定值；组件实例的所有必需输入都必须连接或设定（`__trigger` 除外）。                                                                                                                                                   |
| `端口 xx 被重复连接`                                                   | 一个输入端口只能接一条线；用 `sum` 汇合。                                                                                                                                                                                                               |
| `触发输入 __trigger 只能连接一个触发来源` / `作用域汇合`               | 每个 `__trigger` 只允许一个来源；多条触发链汇合被拒绝，请用 bool 标志 + 逻辑运算 + `triggerOut` 解耦后接唯一 `__trigger`。                                                                                                                              |
| `触发依赖不能形成环路`                                                 | 触发不是数据，不允许触发回边/触发环；改用 bool / 数据标志跨作用域，或把反馈改为数据 / bool 环。                                                                                                                                                         |
| `只有接入 __trigger 的节点才提供 __done 输出`                          | 根作用域节点没有 `__done`；先为该节点接入触发源 / 上游 `__done`，或删除失效的 `__done` 连线。                                                                                                                                                           |
| `连线 ... 源端口不存在` / `目标端口不存在`                             | 端口 id 拼写错误；组件窗口用 `out1` 而不是标签；getter 输出端口必须已在其 `params.outputs` 中选择。                                                                                                                                                     |
| `重复的元件 id` / `重复的连线 id`                                      | ID 在同一张图内必须唯一。                                                                                                                                                                                                                               |
| `组件接口 ... 没有接口块`                                              | 组件定义缺少 `componentInput` / `componentOutput` 别名块。                                                                                                                                                                                              |
| `组件接口 id 重复` / `参数 id 重复或保留`                              | 组件接口或参数 id 冲突；组件接口不能使用保留系统端口名 `__trigger` / `__done`，组件参数不能叫 `componentId`。                                                                                                                                           |
| `组件存在循环引用`                                                     | 组件嵌套不能形成环。                                                                                                                                                                                                                                    |
| `组件内部暂不支持示波器 / 数显笔`                                      | 把 `scope` 或 `probe` 移到顶层；组件内部只能放可执行的数据处理 / 控制块。                                                                                                                                                                               |
| `函数定义无效` / `必须绑定 Update`                                     | 旧 `userFunction` 需补齐 `functionDefinition`、`implementation` 与 `bindings.update`；新工程改用 `functionCall` + `functionModules`。                                                                                                                   |
| `函数对象「...」没有方法「xxx」`                                       | 检查 `params.moduleId`、`params.method` 是否存在于工程 `functionModules` 或内置 `builtin.module.*`；`setGains` / `setOutput` / `setFrequency` / `getOutput` 等动态 setter 已移除，初始化配置改走 `functionInstances.initArgs`，读状态改用 getter 节点。 |
| `函数对象模块 ...`（重复 id / 方法名 / 参数 id / 缺少源码 / 保留端口） | 按第 7.2 节规则修正：模块 id、方法名、参数 id 唯一；`source` 非空；方法、getter 字段与参数 id 不能使用保留系统端口名。                                                                                                                                  |
| 函数对象模块缺少 getter 警告 / 源码中未找到 getter 函数                | 每个函数对象模块必须提供特殊固定钩子 getter（默认 `get`），并在 `getter.fields` 声明可选输出字段；新工程请补齐。                                                                                                                                        |
| `getter 字段「xxx」不存在` / getter 输出字段选择无效                   | `functionCall.params.outputs` 必须是模块 `getter.fields` 中 id 的数组（无重复）；getter 节点只生成已选字段的输出端口。                                                                                                                                  |
| `连线 ... 类型不匹配`                                                  | 触发输出只能连接触发输入或 bool 使能输入；`number` / `bool` 等非触发输出不能连接触发输入；触发输出不能连接 `number` 输入。触发转数据用 `triggerToData`，数据/bool 转触发用 `triggerOut`。                                                               |
| `输入设定值端口 ... 不存在或不支持设定值`                              | `inputValues` 的键必须是有效的普通输入端口 id，且不能包含 `__trigger` / `__done`；端口接线后对应设定值自动停用。                                                                                                                                        |
| 输出非有限数值（NaN / Inf）                                            | 检查除零、发热 / 指数溢出、短路负载；引擎会在运行时中断并报错。                                                                                                                                                                                         |
| `constexpr ... 将按普通元件运行`                                       | 标记但输入不是常数 / 组件内部未全部标记；去掉标记或补齐常数条件。                                                                                                                                                                                       |
| 波形不动 / 一直是 0                                                    | 检查参考源参数、必需输入是否连接、组件是否被 `__trigger` 门控；作用域节点被冻结时不读取输入。                                                                                                                                                           |

---

## 10. 生成前检查清单

- [ ] 根对象 `version` 为 `1`，`meta.name`、`meta.createdAt`、`meta.updatedAt` 非空。
- [ ] `global.tickRate` 是 1–1,000,000 的整数；`global.mode` 默认必须是 `"realtime"`，只有用户明确要求离线批量 / 尽快运行时才写 `"max"`。
- [ ] 每个块都有 `id`、`type`、`name`、`position`、`params`（旧的块级 `trigger` 字段已废弃，不要再写）。
- [ ] 所有 `id` 在同一张图内唯一；所有 `connection.id` 唯一。
- [ ] 每个输入端口最多一条连线；所有必需输入已连接或已通过 `inputValues` 提供设定值；bool / trigger 输入的设定值只能是 `0` / `1`。
- [ ] 端口 id 使用定义中的 id，不是界面标签。
- [ ] 所有组件实例都写了 `params.componentId`；自定义组件定义完整；端口 `kind`（number/bool/trigger）与实际信号语义一致。
- [ ] 所有组件实例必需输入已连接或已在 `inputValues` 中提供设定值；需要门控时连接 `__trigger`；每个 `__trigger` 只有一个来源，触发链用 `__done → __trigger` 串联或扇出，不存在触发环。
- [ ] 根作用域节点（未接 `__trigger`）没有也不使用 `__done`；接入 `__trigger` 的节点才通过系统输出 `__done` 延续作用域；组件定义不声明 `__trigger` / `__done`。
- [ ] 内置算法优先使用函数库：与内置组件能力等价时使用 `functionCall` + `builtin.module.*` 而不是 `builtin.diansai-*` 组件，以减少运行时展开块并提高仿真速度。
- [ ] 函数调用节点写 `params.{moduleId, method, instanceId}`；自定义函数对象完整写入 `functionModules`，内置 `builtin.module.*` 可省略并自动补齐；`methods` 的 `inputs` / `outputs` 与 template 源码行为严格一致（无返回值则无输出端口，`dataReady` 等触发方法输出声明 `kind: "trigger"`）；不调用已移除的动态 setter；需要初始化参数时写入 `functionInstances`（按 `module.params` 顺序传 `init`，运行中不动态改）。
- [ ] 自定义函数对象必须导出 `init` 与特殊 getter（默认 `get`），JSON 写入 `getter: {name,label?,fields:[...]}`；getter 调用节点写 `params.method` 为 getter 名并写 `params.outputs` 选中字段；同 tick 更新后读取用 `update.__done → getter.__trigger`（此时 update 已接入 `__trigger`）。
- [ ] 连线类型合法：触发输出只连接触发输入或 bool 使能输入，非触发输出不连接触发输入，触发输出不连接 `number` 输入；触发用于数值计算时经 `triggerToData` 显式转 0/1。
- [ ] `scope` 与 `probe`（数显笔）只出现在顶层；`scope` 至少连接一个通道，`probe` 的 `u` 已连接或设定。
- [ ] 数据 / bool 反馈环直接连接即可；没有为了“断开反馈环”而滥用 `unitDelay`，只有算法明确需要一拍状态（历史值 / 延迟线）时才使用；触发边不构成反馈环。
- [ ] 可读性硬性检查：顶层没有 PI / QPR / 误差求和 / 控制滤波 / 限幅等控制内部块；所有反馈通过组件输入接入；任一层块数 ≤ 12 且闭环子系统 ≤ 2；否则必须重写，不得输出扁平工程。
- [ ] 常量源之外没有随意标记 constexpr；被 `__trigger` 门控的块、`functionCall`（含 getter）与 `probe` 不标记 constexpr。
- [ ] 文件可被 JSON 解析，没有注释、尾逗号、NaN、Infinity。
- [ ] 每个块的 `position` 明确，节点不重叠、间距合理，组件输入接口在左、输出接口在右。
- [ ] 已用 `npm run sim -- -p <工程.json> --audit-layout --quiet` 通过布局检查。
- [ ] 已用 `npm run sim -- -p <工程.json> -n <本次运行的 tick 数> --quiet` 或浏览器导入验证过编译与运行。

可直接给生成 AI 的任务模板：

```text
你是 LoopSong 工程生成器。只输出一个 JSON 文件，不要输出解释或 Markdown 代码围栏。
严格遵守 docs/AI_PROJECT_GUIDE.md 的 schema、元件库、组件库和校验规则。
目标：<描述控制对象、拓扑、指标、仿真时长与要观察的量>。
要求：内置算法优先使用函数库 functionCall（内置 builtin.module.*）而不是内置组件，运行速度更快；只有用户明确要求组件时才使用内置组件，使用内置组件时只写 params.componentId，不需要展开内部定义；
global.mode 默认写 "realtime"，只有用户明确要求离线批量 / 尽快运行时才写 "max"；
使用自定义组件时完整写入 components；所有必需输入都要连接或在 inputValues 中填写设定值；
使用函数调用时写 functionCall 引用 moduleId / method / instanceId；自定义函数对象完整写入 functionModules（必须提供 init 与 getter 元数据及源码 getter），内置 builtin.module.* 可省略；需要初始化参数时写入 functionInstances；getter 节点在 params.outputs 写选中字段；
bool / trigger 输入的设定值只能是 0 或 1；组件接口端口按需声明 kind（number/bool/trigger），不使用保留系统端口名 __trigger / __done；
触发作用域：未接 __trigger 的节点处于根作用域且没有 __done；接入 __trigger 后获得 __done，用 __done → 下游.__trigger 延续作用域，不允许多个来源汇合、不允许触发回边成环；跨作用域条件用 bool 标志 + 逻辑运算 + triggerOut 解耦；触发转数值用 triggerToData；
数据 / bool 反馈环直接连线即可，不要为了“断开反馈环”添加 unitDelay；触发边不可成环；只有算法明确需要一拍延迟或历史状态时才使用 unitDelay；
如果顶层块数超过 12、闭环子系统超过 2，或控制器内部算法直接出现在顶层，必须先封装为组件并重新自检；
不得输出“能运行但扁平”的工程；
最后按第 10 节检查清单自检；环境允许时用 npm run sim -- -p <文件> -n 100 --quiet 做一次无界面运行验证。
```

---

## 11. 维护清单

每次修改以下内容时，必须同步更新本文件与 `CHANGELOG.md`：

- `Project` / `BlockInstance` / `Connection` / `ComponentDefinition` / `FunctionModuleDefinition` / `FunctionInstanceConfig` 的字段或校验规则；
- 基础元件库的 type、端口、参数、默认值、运行时行为；
- 内置组件库的 id、输入 / 输出、参数、默认值，或新增 / 删除组件；
- 内置函数库的 id、接口、参数、默认值、方法签名，或新增 / 删除函数对象模块；
- 触发、反馈、单位延迟、constexpr、导入解析等仿真语义；
- 便捷导入字段（如 `componentId`、`moduleId`、旧 `userFunction` 的 `functionId`）或迁移规则。
