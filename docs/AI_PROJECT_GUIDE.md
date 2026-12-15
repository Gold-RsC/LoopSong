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
8. **可读性是硬性验收项**：控制回路达到第 8.7 节的触发条件时，必须封装为组件；顶层暴露控制内部算法块的工程视为不合格，即使能运行。
9. 生成完成后执行第 10 节检查清单；不要输出“能运行但扁平”的工程。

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
      "trigger": { "period": 1, "offset": 0, "priority": 0 },
      "constexpr": true
    },
    {
      "id": "gain",
      "type": "gain",
      "name": "增益 3",
      "position": { "x": 340, "y": 160 },
      "params": { "k": 3 },
      "trigger": { "period": 1, "offset": 0, "priority": 0 }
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
      },
      "trigger": { "period": 1, "offset": 0, "priority": 0 }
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

- 每个块都必须有完整的 `trigger` 对象，即使是连续块。连续块的周期会在编译时强制为 `period=1, offset=0`。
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
  "components": []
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
| `components`               | 自定义组件定义数组；内置组件定义可省略，导入时自动补齐。                                                                                                                                                                                                    |

ID 规则：

- 同一张图内 `block.id` 唯一；`connection.id` 唯一。
- 组件 ID 在整个工程中唯一。
- 组件的接口 ID、参数 ID 在组件内唯一。
- 组件参数 ID 不能叫 `componentId`；组件接口 ID 不能叫 `__trigger`。
- 推荐使用可读 ID：`src`、`err`、`pi`、`plant`、`scope`、`c-vout`。
- `variable` 元件的 `name` 会在工程内作为变量名查重，必须唯一。

---

## 3. 块实例（BlockInstance）

```json
{
  "id": "gain1",
  "type": "gain",
  "name": "增益 3",
  "position": { "x": 340, "y": 160 },
  "params": { "k": 3 },
  "trigger": { "period": 1, "offset": 0, "priority": 0 },
  "constexpr": false
}
```

| 字段          | 必需 | 说明                                                                                                                                                                                                           |
| ------------- | ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`          | 是   | 图内唯一。                                                                                                                                                                                                     |
| `type`        | 是   | 元件类型、`"component"` 或 `"userFunction"`。                                                                                                                                                                  |
| `name`        | 是   | 1–120 字符显示名。                                                                                                                                                                                             |
| `position`    | 是   | `{x, y}`，有限数值。                                                                                                                                                                                           |
| `params`      | 是   | 类型相关参数；缺失键按元件默认值补齐。推荐显式写全。                                                                                                                                                           |
| `trigger`     | 是   | `{period, offset, priority}`；见下。                                                                                                                                                                           |
| `constexpr`   | 否   | 常量表达式标记；常量源强制为 `true`。一般生成工程时只给常量源写 `true`。                                                                                                                                       |
| `inputValues` | 否   | 未连接输入端口的直接设定常数，格式 `{"端口id": 数值}`（bool / trigger 端口只能为 `0` 或 `1`）。端口一旦接线，对应设定值自动停用；用于替代只为一个常数输入而添加的常量块（例如 `a+1` 给 `sum` 的 `b` 写 `1`）。 |

### 3.1 触发配置

```json
{ "period": 1, "offset": 0, "priority": 0 }
```

- `period`：正整数 tick 周期；块的输出每隔 `period` 个 tick 更新一次，其余 tick 保持。
- `offset`：0 到 `period-1` 的整数；块在 `tick % period === offset` 时执行。
- `priority`：整数；同一 tick 内先执行优先级小的块。
- 连续块（`continuous` 为 true 的元件，例如积分器、单位延迟、逻辑门、示波器之外的多数数学块）编译时强制 `period=1, offset=0`，但仍必须提供合法的 `trigger` 对象。
- 需要固定控制周期时，最稳妥的方式是使用组件的 `__trigger` 输入做子系统门控，而不是依赖单个块的 period。

### 3.2 constexpr

- 输入全部为常数（未连接，或来自常量 / 已标记 constexpr 的输出）的块可以标记 `constexpr`。
- 标记后只在启动阶段按拓扑序求值一次，随后退出调度；上游参数变化时在下一 tick 重新求值。
- 组件只有在所有输入为常数、且内部元件 / 组件 / 函数全部标记 constexpr 时才能标记。
- `constant` 常量源必须且只能启用 constexpr，不能关闭。
- 生成仿真时**不要**给时钟、积分器、延迟、滤波器、控制器等含状态或时间相关的块标记 constexpr。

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
    "inputValues": { "b": 1 },
    "trigger": { "period": 1, "offset": 0, "priority": 0 }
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
- 连线本身不携带信号类型；bool / trigger 只是 UI 语义，引擎内部统一使用 Float64。`>= 0.5` 视为真。

执行顺序：

- 引擎每个 tick 按**数据流拓扑序**执行到期块，不按 JSON 数组顺序或画布位置；无环路径在同一 tick 内立即传播，下游能读到上游刚写入的值。
- 连续块（`continuous`）每个 tick 执行；周期块只在 `tick % period === offset` 时执行，其余 tick 保持输出；`constexpr` 块启动时求值，不参与每 tick 调度。
- 触发组件只在触发源 `>= 0.5` 的 tick 执行内部块，其余 tick 冻结内部状态与输出。
- **反馈环允许直接连线**：闭环中无法在同一 tick 内定序的回边会被引擎自动标记为延迟边，读取上一 tick 的快照，不会形成代数环。控制环的测量反馈直接接回控制器输入即可，**不需要为了断开反馈环而额外插入 `unitDelay`**。
- **`unitDelay` 只用于算法明确需要一拍状态时**（如保存 `e[n−1]`、上一次输出、滤波器历史状态、显式一拍延迟线）。它在 tick 末采样输入、下一 tick 输出。普通反馈环上额外串 `unitDelay` 会多出一拍延迟（等效多一个 `z⁻¹`），改变闭环相位和稳定性，AI 不要用它“修”反馈连接。
- 已内置的 PI / PID / PR / QPR、SOGI、SPLL、滤波器等组件内部已经包含各自需要的 `unitDelay` 状态，在顶层再次包裹反馈时不要再重复添加。

---

## 5. 基础元件库

所有类型都可以直接出现在 `blocks` 中（`componentInput` / `componentOutput` / `componentParam` 除外，它们只能出现在组件定义内部）。

### 5.1 信号源

| type       | 输入（可选）                                    | 输出      | 参数                                                                                                                             | 说明                                                                                                                                                                                               |
| ---------- | ----------------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `variable` | `set`（写入，可选）                             | `v`       | `initial=0`                                                                                                                      | 名称必须唯一。`set` 输入与其他输入一致：未连接时可用 `inputValues.set` 直接设定；接线或设定值都从第一拍直接输出该值，否则输出 `initial`。不再有噪声相关参数（噪声请用函数发生器的 `noise` 波形）。 |
| `constant` | —                                               | `v`       | `value=1`                                                                                                                        | 常量源，强制 constexpr。                                                                                                                                                                           |
| `clock`    | —                                               | `t`、`dt` | —                                                                                                                                | 当前仿真时间与步长；`dt=1/tickRate`。                                                                                                                                                              |
| `function` | `amplitude?`、`frequency?`、`phase?`、`offset?` | `y`       | `waveform="sine"`、`amplitude=1`、`frequency=50`、`phase=0`、`offset=0`、`duty=0.5`、`startTime=0`、`softStart=0`、`noiseSeed=1` | 信号发生器。波形：`sine/cosine/square/triangle/sawtooth/pulse/step/ramp/dc/noise`。端口未连接时使用 `inputValues` 或默认参数；端口接线后设定值与参数停用，从第一拍起跟随输入。                     |

### 5.2 数学 / 对象

| type          | 输入                     | 输出                  | 参数 / 说明                                                                                                                                                            |
| ------------- | ------------------------ | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sum`         | `a?`、`b?`、`c?`、`d?`   | `y`                   | `signs` 是 `a/b/c/d` 各自的比例系数，长度 4 的数值数组，默认 `[1,1,1,1]`；未连接输入可用 `inputValues` 直接给常数（如 `b:1`）；只累加已连接或已设 `inputValues` 的项。 |
| `gain`        | `u`                      | `y`                   | `k=1`；`y=k·u`。                                                                                                                                                       |
| `multiply`    | `a`、`b`                 | `y`                   | `y=a·b`。                                                                                                                                                              |
| `divide`      | `a`（分子）、`b`（分母） | `y`                   | `y=a/b`；`b=0` 时输出 0。                                                                                                                                              |
| `integrator`  | `u`                      | `y`                   | `initial=0`；Euler 积分 `y += u·dt`。                                                                                                                                  |
| `saturation`  | `u`、`min?`、`max?`      | `y`                   | `min=-1`、`max=1`；上下限未连接用参数，连接后立即跟随输入。                                                                                                            |
| `unitDelay`   | `u`                      | `y`                   | `initial=0`；输出上一 tick 的输入，tick 末采样。仅用于算法明确需要一拍状态的场合（历史值 / 延迟线）；普通反馈环由引擎自动延迟回边，不需要额外插入。                    |
| `sinCos`      | `theta`                  | `sin`、`cos`、`angle` | `method="exact"` 或 `"lut"`；`angle` 为归一化后的角度。                                                                                                                |
| `sqrt`        | `u`                      | `y`                   | `u<=0` 时输出 0。                                                                                                                                                      |
| `atan2`       | `y`、`x`                 | `theta`               | `atan2(y,x)`，弧度。                                                                                                                                                   |
| `abs`         | `u`                      | `y`                   | 绝对值。                                                                                                                                                               |
| `min` / `max` | `a`、`b`                 | `y`                   | 二元最小 / 最大值。                                                                                                                                                    |
| `pow`         | `a`、`b`                 | `y`                   | `a^b`；非有限结果输出 0。                                                                                                                                              |
| `exp`         | `u`                      | `y`                   | 指数；内部限制到 `exp(709)`。                                                                                                                                          |
| `ln`          | `u`                      | `y`                   | 自然对数；`u<=0` 时输出 0。                                                                                                                                            |
| `round`       | `u`                      | `y`                   | `mode="floor"`，可选 `floor/ceil/round/trunc`。                                                                                                                        |
| `mod`         | `a`、`b`                 | `y`                   | 取余；`b=0` 时输出 0。                                                                                                                                                 |
| `sign`        | `u`                      | `y`                   | -1 / 0 / 1。                                                                                                                                                           |
| `accumulator` | `x`、`reset?`            | `y`、`prev`           | `initial=0`；每 tick `y += x`；`reset>=0.5` 时本拍先清零。`prev` 是更新前值。                                                                                          |
| `sampleHold`  | `u`、`enable`            | `y`                   | `initial=0`；`enable>=0.5` 时采样 `u`，否则保持。                                                                                                                      |

### 5.3 逻辑

| type         | 输入             | 输出   | 参数 / 说明                                                                        |
| ------------ | ---------------- | ------ | ---------------------------------------------------------------------------------- |
| `compare`    | `a`、`b`         | `y`    | `mode="gt"`，可选 `gt/ge/lt/le/eq/ne`；真输出 1，假输出 0。                        |
| `select`     | `cond`、`a`、`b` | `y`    | `cond>=0.5` 时选 `a`，否则选 `b`。                                                 |
| `and`        | `a`、`b`         | `y`    | 逻辑与。                                                                           |
| `or`         | `a`、`b`         | `y`    | 逻辑或。                                                                           |
| `not`        | `u`              | `y`    | 逻辑非。                                                                           |
| `xor`        | `a`、`b`         | `y`    | 逻辑异或。                                                                         |
| `triggerOut` | `u`              | `trig` | `mode="rising"`，可选 `rising/falling/level`；把 bool 转成单 tick 触发或电平触发。 |

### 5.4 示波器

`scope` 只能放在顶层工程，不能放进组件内部。

| 字段 / 参数          | 说明                                                            |
| -------------------- | --------------------------------------------------------------- |
| 输入                 | `ch1` … `ch8` 全部可选                                          |
| `bufferSize`         | 每通道缓冲点数，整数且 `>=100`，默认 100000                     |
| `timeWindow`         | 显示时间窗，秒，`>0`，默认 0.02                                 |
| `triggerMode`        | `auto` / `normal` / `free`                                      |
| `triggerEdge`        | `rising` / `falling`                                            |
| `triggerLevel`       | 触发电平                                                        |
| `triggerSource`      | 触发源；通常留空使用第一个连接通道                              |
| `triggerHoldoff`     | 两次有效触发之间的最小时间间隔（秒），`>=0`，默认 0（关闭）     |
| `triggerPreFraction` | 触发点在显示窗口中的位置占比，`0..0.99`，默认 0.3（30% 预触发） |

至少连接一个通道；未连接通道只产生警告，不阻止编译。

### 5.5 隐藏 / 兼容块

以下块仍能加载，但不建议在新工程中使用：

- 原生控制器：`pOnly`、`pi`、`pd`、`pid`、`pr`、`qpr`。请改用组件库中的 `builtin.diansai-*` 控制器组件。
- 组件接口块：`componentInput`、`componentOutput`、`componentParam`。只在组件定义的内部图中使用，详见第 6 节。
- 旧工程中的 `clamp` 会在导入时自动迁移为 `saturation`。

---

## 6. 组件库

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
  },
  "trigger": { "period": 1, "offset": 0, "priority": 0 }
}
```

注意：

- 组件的输入端口默认都是必需的，必须逐条连接（或在实例 `inputValues` 中提供设定值）；组件定义中显式标了 `optional: true` 的输入可以省略（例如 SPWM 的 `phase` 外部相位输入，仅在 `phase_sync=true` 时需要连接）。实例上的 `__trigger` 是可选触发输入。
- 输出端口用组件定义中的 id，例如 `out1`、`out2`；不要用显示标签当端口 id。
- `params.componentId` 不能省略；其余参数可以省略并使用组件默认值，但推荐写全。
- `trigger` 对组件实例仍要写；组件内部各块还有自己的触发周期，实例的 `__trigger` 负责整体门控。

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
| `builtin.diansai-mppt`         | MPPT 扰动观察法         | `v`（输入电压）、`i`（输入电流）   | `d`（占空比）                                                                                                                                         | `step=0.01`、`min_duty=0`、`max_duty=1`、`period=1000`                                               |

`builtin.diansai-sin-analyzer.out7`、`power-meter.out8`、`dc-meter.out5` 是单 tick 触发脉冲，可以直接接组件 `__trigger`。内置组件已显式声明端口类型：上述触发输出为 `trigger`，`sin-analyzer.out8` / `power-meter.out9` 的 `locked` 为 `bool`，其余为 `number`；内置组件内部块的旧参数也已迁移到统一的 `inputValues`。

#### 控制器

| componentId            | 名称        | 输入                                                                       | 输出                                      | 主要参数                                                                     |
| ---------------------- | ----------- | -------------------------------------------------------------------------- | ----------------------------------------- | ---------------------------------------------------------------------------- |
| `builtin.diansai-p`    | P 控制器    | `r`、`y`                                                                   | `u`                                       | `kp=1`、`out_min=-10`、`out_max=10`                                          |
| `builtin.diansai-pi`   | PI 控制器   | `r`、`y`                                                                   | `u`                                       | `kp=1`、`ki=50`、`out_min=-10`、`out_max=10`、`initial_output=0`             |
| `builtin.diansai-pd`   | PD 控制器   | `r`、`y`                                                                   | `u`                                       | `kp=1`、`kd=0.001`、`out_min=-10`、`out_max=10`、`initial_output=0`          |
| `builtin.diansai-pid`  | PID 控制器  | `r`、`y`                                                                   | `u`                                       | `kp=1`、`ki=50`、`kd=0.001`、`out_min=-10`、`out_max=10`、`initial_output=0` |
| `builtin.diansai-pr`   | PR 控制器   | `r`、`y`                                                                   | `u`                                       | `kp=1`、`kr=100`、`f0=50`、`out_min=-10`、`out_max=10`                       |
| `builtin.diansai-qpr`  | QPR 控制器  | `r`、`y`                                                                   | `u`                                       | `kp=1`、`kr=100`、`f0=50`、`wc=5`、`out_min=-10`、`out_max=10`               |
| `builtin.diansai-spwm` | SPWM 调制器 | `amp`（调制比 0~1）、`freq`（输出频率 Hz）、`phase?`（外部相位 rad，可选） | `duty`（占空比）、`theta`（本拍相位 rad） | `pwm_freq=20000`、`phase_sync=false`                                         |

`builtin.diansai-spwm` 对齐模板 `control/ac/spwm`，是纯调制器，不包含测量与控制器：

- 每个 PWM 周期调用一次；仿真中工程 `tickRate` 应与 `pwm_freq` 一致（默认都是 `20000`）。
- 调制公式：`duty = clamp(0.5 + 0.5 * amp * Sin_Lut_Get(theta), 0.02, 0.98)`；`amp` 内部限幅到 `[0, 1]`，对应 `SPWM_Set_Amplitude`。
- `freq` 对应 `SPWM_Set_Frequency`：每拍更新 `delta = 2π * freq / pwm_freq`。
- 默认使用内部相位累加器：每拍输出当前 `theta` 后推进 `delta`，超过 `2π` 时减去 `2π`。
- `phase_sync=true` 时每拍把 `phase` 输入归一化到 `[0, 2π)` 后作为本拍相位，对应 `SPWM_Set_Phase`；此时必须连接 `phase` 输入，否则未连接的输入按 0 处理。默认 `phase_sync=false` 时 `phase` 可省略。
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
      "params": { "portId": "in1" },
      "trigger": { "period": 1, "offset": 0, "priority": 0 }
    },
    {
      "id": "gain",
      "type": "gain",
      "name": "增益",
      "position": { "x": 220, "y": 0 },
      "params": { "k": { "$param": "k" } },
      "trigger": { "period": 1, "offset": 0, "priority": 0 }
    },
    {
      "id": "out",
      "type": "componentOutput",
      "name": "输出 out1",
      "position": { "x": 440, "y": 0 },
      "params": { "portId": "out1" },
      "trigger": { "period": 1, "offset": 0, "priority": 0 }
    },
    {
      "id": "k-src",
      "type": "componentParam",
      "name": "参数 k",
      "position": { "x": 0, "y": 180 },
      "params": { "paramId": "k" },
      "trigger": { "period": 1, "offset": 0, "priority": 0 }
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
- 组件内部不支持 `scope`。
- 嵌套组件必须在同一工程的 `components` 中，或使用可自动补齐的内置组件。
- 组件定义不能直接声明 `__trigger`；触发输入只存在于组件实例上。
- 组件实例必须连接所有必需输入，或在实例 `inputValues` 中提供设定值；定义中标记 `optional: true` 的输入可以省略，未连接时内部读到 0。内部别名块的 `in` 输入由外部连线在展开时自动接入，不需要在组件定义里连。

---

## 7. 函数库

函数块是用户提供的 JavaScript 算法。它既可以把完整定义嵌进工程，也可以用内置函数 id 在导入时自动展开。

### 7.1 使用内置函数

```json
{
  "id": "pi-fn",
  "type": "userFunction",
  "name": "PI 函数",
  "position": { "x": 320, "y": 180 },
  "params": {
    "functionId": "builtin.fn.pi",
    "kp": 2,
    "ki": 40,
    "out_min": -10,
    "out_max": 10,
    "initial_output": 0
  },
  "trigger": { "period": 1, "offset": 0, "priority": 0 }
}
```

导入时 `functionId` 会被展开为完整 `functionDefinition`，未给出的函数参数使用内置默认值。内置函数：

| functionId                | 名称       | 输入     | 输出                                                                                                     | 参数                                                               |
| ------------------------- | ---------- | -------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `builtin.fn.pi`           | PI 控制器  | `r`、`y` | `u`                                                                                                      | `kp=1`、`ki=50`、`out_min=-10`、`out_max=10`、`initial_output=0`   |
| `builtin.fn.qpr`          | QPR 控制器 | `r`、`y` | `u`                                                                                                      | `kp=1`、`kr=100`、`f0=50`、`wc=5`、`out_min=-10`、`out_max=10`     |
| `builtin.fn.sin-analyzer` | 正弦分析器 | `u`      | `rms`、`freq`、`amplitude`、`theta`、`rms_total`、`dc_offset`、`data_ready`（trigger）、`locked`（bool） | `grid_freq=50`、`min_freq=45`、`max_freq=55`、`zcd_threshold=0.01` |

### 7.2 自定义函数定义

把完整定义放在块参数 `functionDefinition` 中，同时在块参数顶层补齐函数参数：

```json
{
  "id": "fn.slew",
  "name": "速率限制",
  "description": "每个 tick 最多变化 step",
  "inputs": [{ "id": "u", "label": "u" }],
  "outputs": [{ "id": "y", "label": "y", "kind": "number" }],
  "params": [{ "id": "step", "label": "每 tick 最大变化", "kind": "number", "defaultValue": 0.1 }],
  "implementation": "function update(ctx) {\n  const target = ctx.inputs.u;\n  const prev = ctx.outputs.y;\n  const step = ctx.params.step;\n  const delta = target - prev;\n  const next = prev + Math.max(-step, Math.min(step, delta));\n  return { y: next };\n}\nmodule.exports = { update };",
  "bindings": { "update": "update" }
}
```

组件的完整函数块形状：

```json
{
  "id": "slew",
  "type": "userFunction",
  "name": "速率限制",
  "position": { "x": 320, "y": 180 },
  "params": {
    "functionDefinition": {
      "id": "fn.slew",
      "name": "速率限制",
      "description": "",
      "inputs": [{ "id": "u", "label": "u" }],
      "outputs": [{ "id": "y", "label": "y", "kind": "number" }],
      "params": [
        { "id": "step", "label": "每 tick 最大变化", "kind": "number", "defaultValue": 0.1 }
      ],
      "implementation": "function update(ctx) {\n  const target = ctx.inputs.u;\n  const prev = ctx.outputs.y;\n  const step = ctx.params.step;\n  const delta = target - prev;\n  const next = prev + Math.max(-step, Math.min(step, delta));\n  return { y: next };\n}\nmodule.exports = { update };",
      "bindings": { "update": "update" }
    },
    "step": 0.1
  },
  "trigger": { "period": 1, "offset": 0, "priority": 0 }
}
```

函数定义字段：

| 字段             | 规则                                                                                                                                 |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `id`             | 函数定义 id，自定义建议不要以 `builtin.` 开头。                                                                                      |
| `name`           | 显示名。                                                                                                                             |
| `inputs`         | `{id,label,unit?,kind?}`；`kind` 可选 `number/bool/trigger`，决定端口语义与颜色；bool / trigger 输入的 `inputValues` 只能是 0 或 1。 |
| `outputs`        | 同上。                                                                                                                               |
| `params`         | `{id,label,kind,defaultValue,unit?,min?,max?,step?,options?,help?}`。                                                                |
| `implementation` | JS 源码字符串，必须非空；不能使用 `import` / `require` / DOM。                                                                       |
| `bindings`       | `{init?,update,reset?,trigger?}`；`update` 必需，其余可选。                                                                          |

生命周期：

1. 首次执行：`Init` → `Update`；
2. 之后每 tick：`Update`，如果有 `trigger` 绑定，再执行 `Trigger`；
3. 仿真复位：清空 `state`，执行 `Reset`。

运行时上下文 `ctx`：

| 字段                                                | 说明                                        |
| --------------------------------------------------- | ------------------------------------------- |
| `ctx.state`                                         | 可读写对象，跨 tick 保持；复位时清空。      |
| `ctx.params`                                        | 函数参数副本（不含 `functionDefinition`）。 |
| `ctx.inputs`                                        | 以输入 id 为键的数值对象。                  |
| `ctx.outputs`                                       | 以输出 id 为键的上一拍输出。                |
| `ctx.tick` / `ctx.time` / `ctx.dt` / `ctx.tickRate` | 当前 tick、时间、步长、tick 率。            |

返回值：

- 返回对象 `{ 输出id: 数值 }`；
- 返回数组时按输出定义顺序写入；
- 只有一个输出时可返回标量；
- `Trigger` 返回布尔 / 数值时写入唯一的 trigger 输出。

注意：

- 函数块本身按连续块执行（每 tick），不要依赖块的 `period` 降频。
- 标记 constexpr 的函数应为纯函数，否则参数变化时的重新求值会再次改变内部状态。

---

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
- 反馈环直接连线即可：引擎自动把成环的回边作为上一 tick 快照读取，不会产生代数环；**不要为了“断开反馈环”而额外插入 `unitDelay`**，否则会多出一拍相位滞后。只有算法确实需要一拍延迟（例如测量延迟一拍、保存上一拍误差）时才显式使用 `unitDelay`。

### 8.4 级联 / 离散控制

- 外环输出作为内环参考。
- 需要固定采样周期时，用 `triggerOut` / `data_ready` 接组件 `__trigger`，让整个控制子系统按触发执行。
- 触发信号为 `>= 0.5` 时有效；单 tick 脉冲由 `triggerOut(mode="rising")` 产生。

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

1. **控制器必须封装为组件**：PI / P / QPR、误差求和、控制滤波、限幅 / 抗饱和、前馈、状态机等控制内部块，不得直接出现在顶层，必须放入组件。
2. **反馈必须从组件输入进入**：参与闭环计算的测量量（v_out、i_L、转速、位置等）必须连接到控制组件的输入端口（例如 `r`、`y`），不得在顶层展开误差计算。控制器组件接口必须语义化：控制器用 `r` / `y` / `u`，测量或对象用 `u` / `vout` / `iL` 等，禁止用 `in1` / `out1` 掩盖含义。
3. **每个闭环必须对应一个命名组件**：例如「电压外环 PI」「电流内环 QPR」「速度环 PI」；组件内部可以继续嵌套组件。
4. **顶层只允许出现**：信号源、被控对象 / 功率级、控制组件 / 子系统组件、示波器、必要的常量 / 时钟，以及它们之间的连线。顶层不得出现控制器内部算法块。
5. **递归封装直到达标**：触发条件成立时，必须递归封装，直到每一层都满足「块数 ≤ 12、闭环子系统 ≤ 2」。仍不满足时，把整个闭环（控制器 + 对象 + 反馈）封装成子系统组件。
6. **组件内部同样受约束**：不得把混乱从顶层转移到组件内部；组件画布也要按同一标准检查。
7. **组件随工程交付**：自定义组件定义必须放入 `components`；内置组件用 `params.componentId` 引用并自动补齐。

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
- 组件接口节点布局：`componentInput` 放在内部图左侧，`componentOutput` 放在右侧；节点按真实面积计算占位（固定宽 196px、高度上限约 171px），节点不得重叠，边缘间距不小于 16px。建议列间距不小于 120px、行间距不小于 80px、接口列与内部图间距不小于 200px，为导线留出走线通道。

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
      },
      "trigger": { "period": 1, "offset": 0, "priority": 0 }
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
      },
      "trigger": { "period": 1, "offset": 0, "priority": 0 }
    },
    {
      "id": "plant",
      "type": "gain",
      "name": "被控增益对象",
      "position": { "x": 580, "y": 160 },
      "params": { "k": 2 },
      "trigger": { "period": 1, "offset": 0, "priority": 0 }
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
      },
      "trigger": { "period": 1, "offset": 0, "priority": 0 }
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

| 参数                       | 说明                                                         |
| -------------------------- | ------------------------------------------------------------ |
| `--ticks, -n <整数>`       | 运行指定 tick 数                                             |
| `--seconds, -s <秒>`       | 运行指定秒数，按工程 `tickRate` 换算                         |
| `--csv <文件>`             | 导出 `tick,time,信号...` CSV                                 |
| `--json <文件>`            | 导出最终 tick / time / 信号值 JSON                           |
| `--signal <blockId.port>`  | 指定信号，可重复；组件内部块用运行时 id（如 `inst::gain.y`） |
| `--scope <scopeId>`        | 用指定示波器的通道作为默认信号                               |
| `--sample-every <整数>`    | CSV 采样间隔 tick，默认 1                                    |
| `--set <blockId.param=值>` | 覆盖顶层块参数，值按 JSON 解析，可重复                       |
| `--list-signals`           | 列出所有运行时块输出后退出                                   |
| `--audit-layout`           | 检查节点重叠、间距与接口方向后退出                           |
| `--quiet`                  | 只输出错误与最终文件信息                                     |

行为约定：

- 命令行固定以 `max` 模式运行，不受实时节拍限制。
- 未指定 `--signal` 时优先使用示波器通道源；工程没有示波器时默认导出顶层基础块输出。
- 信号名是运行时块 id；组件内部块带实例前缀（`inst::inner.port`），先用 `--list-signals` 查看最稳妥。组件实例的对外输出不会以实例 id 出现在运行时信号列表里，推荐把示波器接到组件输出让默认导出自动解析，或使用内部输出别名（如 `inst::out.y`）。
- `--ticks N` 的 CSV 有 N 行数据（表头另计），每个采样点对应执行后的 tick。
- `--set` 只覆盖顶层块的参数；组件实例参数直接用实例块 id 覆盖。
- 运行时出现 NaN / Inf 或块异常会立即停止，并打印元件、端口、tick、输入与参数。
- `--audit-layout` 返回 0 表示布局通过；返回 1 表示存在重叠、间距过小或接口方向问题。
- 批量实验的典型循环：复制工程 JSON → `--set` 改参数 → `--json` / `--csv` 收集结果 → 在脚本里比较。

---

## 9. 导入、校验与常见错误

导入步骤：

1. 保存为 `.json`。
2. LoopSong 顶栏「文件」→「加载工程 JSON」。
3. 若编译失败，右侧诊断会列出错误；画布上对应节点显示红色 `!`。
4. 修复后重新导入；参数和拓扑在运行中改动会被锁定或需暂停。

运行错误定位：

- 运行时出现 `NaN` / `±Infinity`，或块函数抛出异常，仿真会立即暂停。
- 工具栏的红色「错误」按钮可打开「工程诊断」；诊断会显示元件名与类型、输出端口、tick / 时间、当时的输入值、参数值，以及可能原因。
- 对应元件节点会标红；组件内部块的错误会把外层组件实例一起标红。
- 常见原因：除以 0、`sqrt` / `ln` 等定义域外运算、数值溢出、反馈发散、函数实现抛错。
- `divide` / `mod` 块在分母为 0 时按约定输出 0；如果希望暴露问题，应让后续运算产生非有限值，或改用函数实现并显式抛错。
- 错误发生后模拟器停在当前 tick；修改参数后先点击「复位」再重新运行，避免从半完成的 tick 继续。

内置解析：

- 组件实例的 `componentId` 是 `builtin.*` 时，自动补定义；
- 函数块 `params.functionId` 是内置 id 时，自动展开；
- 自定义组件 / 自定义函数不会被猜测，必须完整提供；
- 导入后再次「保存工程 JSON」会把补齐的内置定义一并写出；如需保持精简，可以手工删除 `components` 中 id 以 `builtin.` 开头的项，下次导入仍会自动补齐。

常见错误：

| 现象 / 诊断                                | 原因与修复                                                                                            |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| `未知元件类型「xxx」`                      | `type` 拼写错误；参考第 5 节。                                                                        |
| `引用的组件不存在`                         | 自定义组件的完整定义没有放进 `components`。                                                           |
| `必需输入 xx 未连接`                       | 补齐连线或在 `inputValues` 中填写设定值；组件实例的所有必需输入都必须连接或设定（`__trigger` 除外）。 |
| `端口 xx 被重复连接`                       | 一个输入端口只能接一条线；用 `sum` 汇合。                                                             |
| `连线 ... 源端口不存在` / `目标端口不存在` | 端口 id 拼写错误；组件窗口用 `out1` 而不是标签。                                                      |
| `触发偏移必须位于 0..period-1`             | 检查每个块的 `trigger.offset < trigger.period`。                                                      |
| `重复的元件 id` / `重复的连线 id`          | ID 在同一张图内必须唯一。                                                                             |
| `组件接口 ... 没有接口块`                  | 组件定义缺少 `componentInput` / `componentOutput` 别名块。                                            |
| `组件接口 id 重复` / `参数 id 重复`        | 组件接口或参数 id 冲突。                                                                              |
| `组件存在循环引用`                         | 组件嵌套不能形成环。                                                                                  |
| `组件内部暂不支持示波器`                   | 把 `scope` 移到顶层。                                                                                 |
| `函数定义无效` / `必须绑定 Update`         | 补齐 `functionDefinition`、`implementation` 与 `bindings.update`。                                    |
| 输出非有限数值（NaN / Inf）                | 检查除零、发热 / 指数溢出、短路负载；引擎会在运行时中断并报错。                                       |
| `constexpr ... 将按普通元件运行`           | 标记但输入不是常数 / 组件内部未全部标记；去掉标记或补齐常数条件。                                     |
| 波形不动 / 一直是 0                        | 检查参考源参数、必需输入是否连接、组件是否被 `__trigger` 门控。                                       |

---

## 10. 生成前检查清单

- [ ] 根对象 `version` 为 `1`，`meta.name`、`meta.createdAt`、`meta.updatedAt` 非空。
- [ ] `global.tickRate` 是 1–1,000,000 的整数；`global.mode` 默认必须是 `"realtime"`，只有用户明确要求离线批量 / 尽快运行时才写 `"max"`。
- [ ] 每个块都有 `id`、`type`、`name`、`position`、`params`、`trigger`。
- [ ] 所有 `id` 在同一张图内唯一；所有 `connection.id` 唯一。
- [ ] 每个输入端口最多一条连线；所有必需输入已连接或已通过 `inputValues` 提供设定值；bool / trigger 输入的设定值只能是 `0` / `1`。
- [ ] 端口 id 使用定义中的 id，不是界面标签。
- [ ] 所有组件实例都写了 `params.componentId`；自定义组件定义完整；端口 `kind`（number/bool/trigger）与实际信号语义一致。
- [ ] 所有组件实例必需输入已连接或已在 `inputValues` 中提供设定值；需要门控时连接 `__trigger`。
- [ ] 自定义函数有 `functionDefinition` 与顶层参数；内置函数可只用 `functionId`。
- [ ] `scope` 只出现在顶层，且至少连接一个通道。
- [ ] 反馈环直接连接即可；没有为了“断开反馈环”而滥用 `unitDelay`，只有算法明确需要一拍状态（历史值 / 延迟线）时才使用。
- [ ] 可读性硬性检查：顶层没有 PI / QPR / 误差求和 / 控制滤波 / 限幅等控制内部块；所有反馈通过组件输入接入；任一层块数 ≤ 12 且闭环子系统 ≤ 2；否则必须重写，不得输出扁平工程。
- [ ] 常量源之外没有随意标记 constexpr。
- [ ] 文件可被 JSON 解析，没有注释、尾逗号、NaN、Infinity。
- [ ] 每个块的 `position` 明确，节点不重叠、间距合理，组件输入接口在左、输出接口在右。
- [ ] 已用 `npm run sim -- -p <工程.json> --audit-layout --quiet` 通过布局检查。
- [ ] 已用 `npm run sim -- -p <工程.json> -n <本次运行的 tick 数> --quiet` 或浏览器导入验证过编译与运行。

可直接给生成 AI 的任务模板：

```text
你是 LoopSong 工程生成器。只输出一个 JSON 文件，不要输出解释或 Markdown 代码围栏。
严格遵守 docs/AI_PROJECT_GUIDE.md 的 schema、元件库、组件库和校验规则。
目标：<描述控制对象、拓扑、指标、仿真时长与要观察的量>。
要求：使用内置组件时只写 params.componentId，不需要展开内部定义；
global.mode 默认写 "realtime"，只有用户明确要求离线批量 / 尽快运行时才写 "max"；
使用自定义组件时完整写入 components；所有必需输入都要连接或在 inputValues 中填写设定值；
bool / trigger 输入的设定值只能是 0 或 1；组件接口端口按需声明 kind（number/bool/trigger）；
反馈环直接连线即可，不要为了“断开反馈环”添加 unitDelay；只有算法明确需要一拍延迟或历史状态时才使用 unitDelay；
如果顶层块数超过 12、闭环子系统超过 2，或控制器内部算法直接出现在顶层，必须先封装为组件并重新自检；
不得输出“能运行但扁平”的工程；
最后按第 10 节检查清单自检；环境允许时用 npm run sim -- -p <文件> -n 100 --quiet 做一次无界面运行验证。
```

---

## 11. 维护清单

每次修改以下内容时，必须同步更新本文件与 `CHANGELOG.md`：

- `Project` / `BlockInstance` / `Connection` / `ComponentDefinition` / `FunctionDefinition` 的字段或校验规则；
- 基础元件库的 type、端口、参数、默认值、运行时行为；
- 内置组件库的 id、输入 / 输出、参数、默认值，或新增 / 删除组件；
- 内置函数库的 id、接口、参数、默认值；
- 触发、反馈、单位延迟、constexpr、导入解析等仿真语义；
- 新增的便捷导入字段（如 `functionId`）或迁移规则。
