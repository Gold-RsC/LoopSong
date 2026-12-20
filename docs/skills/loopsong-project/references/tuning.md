# 设计目标、评估、事件与 AI 调参

> 对应命令行能力：`--evaluate`、`--sweep`、`--events`、`--at-tick`、`--at-seconds`、`--summary / --measure`、`--trace`、`--validate`、`--list-signals`、`--list-functions`、`--describe-block`。用于让 AI 按目标指标迭代参数、批量实验、注入动态事件并定位问题；所有命令只读 / 写本地工程 JSON 与结果文件。

## 1. 设计目标（testbench）

在工程 JSON 根节点添加可选的 `testbench` 字段，描述验收工况、观测信号、指标与合格线。`testbench` 不影响浏览器正常仿真，但会被 `decodeProject` 校验。

```json
{
  "testbench": {
    "name": "增益验收",
    "seconds": 0.05,
    "events": [
      {
        "id": "load-step",
        "at": { "tick": 40 },
        "actions": [{ "path": "load.current", "value": 5 }]
      }
    ],
    "scenarios": [
      {
        "id": "custom",
        "overrides": {
          "component:user.pi.kp": 0.02,
          "function:builtin.module.pi#v-pi.ki": 0.001
        },
        "events": [
          {
            "id": "recover",
            "after": { "event": "load-step", "delaySeconds": 0.01 },
            "actions": [{ "path": "load.current", "value": 1 }]
          }
        ]
      }
    ],
    "metrics": [
      { "id": "final", "type": "final", "signal": "Uo", "min": 3, "max": 7, "weight": 2 },
      { "id": "tracking", "type": "rmsError", "signal": "gain.y", "reference": 6, "max": 1 }
    ]
  }
}
```

字段说明：

| 字段                   | 说明                                                               |
| ---------------------- | ------------------------------------------------------------------ |
| `name` / `description` | 可选，测试台名称与说明                                             |
| `seconds` / `ticks`    | 可选，默认运行时长（二选一）；都未指定时默认 1 秒                  |
| `scenarios`            | 可选工况数组；缺省时只有隐式 `default` 工况；最多 50 个，`id` 唯一 |
| `events`               | 可选，所有工况共享的事件时间轴（见 §1.2）                          |
| `metrics`              | 必需，1–200 项指标；`id` 可选但给出时必须唯一                      |

工况（scenario）可覆盖：

- `params`：`{ "blockId": { "paramId": value } }`，覆盖顶层块 / 组件实例 / 组件内部绑定前的实例参数；
- `inputValues`：`{ "blockId": { "portId": number } }`，覆盖未连接输入的设定值；
- `functionInstances`：`{ "instanceId": { "paramId": value } }`，覆盖已存在函数实例的 `initArgs`；
- `overrides`：`{ "path": value }`，与 `--set` 使用完全相同的路径语法（见 §3.3），支持 `component:` 内部参数、`function:` / `instance:` 函数实例与 `blockId.inputValues.port`；同时存在时先应用旧字段，再按 `overrides` 声明顺序应用；
- `events`：该工况专属事件（与 `testbench.events` 和 CLI 事件合并）；
- `seconds` / `ticks`：该工况的时长；优先级为命令行 `-n/-s` > 工况 > testbench > 默认 1 秒。

初始条件通过 `overrides` 设置状态块 `initial` 参数实现（例如 `integrator.initial`、`component:user.ctrl.integrator.initial` 或 `function:<moduleId>#<id>.<param>`）；运行中的事件修改 `initial` 不会重置当前状态，只影响下一次复位。

### 1.1 窗口（metric.window）

| 字段                                | 说明                                                                                            |
| ----------------------------------- | ----------------------------------------------------------------------------------------------- |
| `fromSeconds` / `toSeconds`         | 绝对时间窗口（秒），可单边省略，缺省 0 到运行结束                                               |
| `lastSeconds`                       | 只取最后 N 秒                                                                                   |
| `lastCycles`                        | 只取最后 N 个基波周期；需要窗口或指标提供 `fundamentalHz`                                       |
| `triggerOn`                         | `{ signal, edge?, level? }`：在触发信号首次指定边沿穿越后开窗；`level` 缺省用中点阈值 + 5% 迟滞 |
| `offsetSeconds` / `durationSeconds` | 仅与 `triggerOn` 搭配：窗口起点 = 触发时刻 + offset，终点 = 起点 + duration（缺省到运行结束）   |
| `fundamentalHz`                     | 供 `lastCycles` 或整周期对齐使用的基波频率                                                      |

规则：

- `from/to`、`lastSeconds`、`lastCycles`、`triggerOn` 四种方式只能选择一种；
- 指标时间窗口若没有采样点或触发信号未出现指定穿越，指标 `value: null` 并在 `note` 说明；
- `thd / harmonicContent / harmonicFrequency / phaseDifferenceDeg` 默认启用整周期对齐（`metric.alignToCycles: false` 可关闭）：在窗口末端取最近整数个基波周期（允许一个采样步长的误差）作为有效窗口，实际窗口与周期数写入 `details.effectiveWindow`；不足 1 个周期时不裁剪并给出 `note`；
- 谐波与相位计算使用 Hann 窗单频点 DFT（与示波器 `analyzeHarmonics` 相同）；THD 需要至少若干完整周期与足够采样点，采样率需高于目标最高谐波频率的 2 倍（Nyquist）；频率偏差、非整周期与低采样点数会引入误差。

### 1.2 事件时间轴（testbench 与 CLI 共用）

事件统一格式 `{ id?, comment?, at?, when?, after?, actions: [{ path, value }], once? }`，触发器三选一：

| 触发器                                           | 说明                                                                                                                                                                                                             |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `at: { tick }`                                   | 在指定 tick **执行前**应用 action；tick 从 0 开始，与 trace / 调试单步 tick 编号一致                                                                                                                             |
| `at: { seconds }`                                | 换算 `tick = Math.round(seconds * tickRate)`；`tick` 与 `seconds` 只能二选一                                                                                                                                     |
| `when: { signal, op, level, forTicks? }`         | 每个 tick 执行完成后检查输出；`op` 为 `>`、`>=`、`<`、`<=`、`==`、`!=`；条件连续满足 `forTicks`（默认 1）个 tick 后触发，动作从下一 tick 生效；`once` 默认 `true`，设为 `false` 时在条件重新由假变真后可再次触发 |
| `after: { event, delayTicks? \| delaySeconds? }` | 被引用事件生效后再延迟指定 tick 数 / 秒数触发本事件（延迟默认 0）；`event` 必须存在于合并后的事件表中                                                                                                            |

- 每个事件必须包含至少 1 个 action（最多 50 个）；`path` 使用与 `--set` 相同的路径语法；
- 同一 tick 的执行顺序：CLI 内联 `--at-tick` / `--at-seconds`（命令行顺序）→ `--events` 文件顺序 → `testbench.events` → `scenario.events`；
- 时间超过运行时长的 `at` 事件不会执行；`when` 在最后一个 tick 之后才满足时没有下一 tick 可应用；结果中的 `applied`（触发过的不同事件数）与 `total` 差值可看出未执行事件，`occurrences` 记录实际触发次数；
- 事件只允许修改运行时参数 / 输入设定值 / 函数实例 `initArgs` / 组件内部块参数，不允许改变拓扑、连线、元件类型或 `constexpr`；路径错误、条件信号无法解析、`after` 引用不存在等属于 `config` 错误；
- 动作通过 `Simulation` 增量更新 API 应用，不重置 tick 与历史状态；事件记录写入普通运行 / 评估 / 候选 JSON 的 `events` 字段与 trace 的 `parameterChange` 事件。

## 2. 指标定义

每条指标通用字段：

| 字段                              | 说明                                                                                                                                                 |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                              | 可选，结果中的指标名；省略时自动生成                                                                                                                 |
| `type`                            | 指标类型，见 §2.1–§2.4                                                                                                                               |
| `signal`                          | 观测信号：运行时 id `blockId.port`（组件内部块如 `inst::gain.y`）或工程 `signals` 别名；`expression` 与跨工况指标可省略 / 用 `signalA` / `signalB`   |
| `reference`                       | 参考目标：误差 / 阶跃 / 相位 / `rmsRatio` / `recoveryTime` 的数值或参考信号（`phaseDifferenceDeg` 与 `rmsRatio` 必须是参考信号）                     |
| `expr` / `vars`                   | `expression` 必填安全表达式与可选局部变量映射（变量 -> 信号 id / 别名）                                                                              |
| `voltage` / `current`             | `power` / `powerFactor` 必填电压、电流信号                                                                                                           |
| `input` / `output`                | `efficiency` 必填 `{ voltage, current }` 输入与输出信号                                                                                              |
| `fundamentalHz`                   | `thd` / `harmonicContent` / `harmonicFrequency` 必填；`phaseDifferenceDeg` 可选（缺省自动检测）                                                      |
| `order` / `minOrder` / `maxOrder` | `harmonicContent` 的 `order` 必填（>=2）；`thd` 的 `maxOrder` 默认 20；`harmonicFrequency` 默认分析 2..20 次                                         |
| `alignToCycles`                   | 谐波 / 相位指标是否整周期对齐，默认 `true`                                                                                                           |
| `tolerance` / `tolerancePercent`  | `settlingTime` / `recoveryTime` 的误差带（绝对或相对阶跃幅度 %，默认 2%）                                                                            |
| `initial`                         | 可选，阶跃类指标初始值；缺省取窗口内首个采样值                                                                                                       |
| `tripSignal` / `edge` / `level`   | `tripPeak` 的保护 / 触发信号；`tripTime` / `tripPeak` / `recoveryTime.trigger` 的边沿（默认 `rising`）与阈值（默认 0.5）                             |
| `trigger`                         | `recoveryTime` 可选 `{ signal, edge?, level? }`，缺省从窗口起点开始恢复计时                                                                          |
| `aggregate` / `relativeTo`        | 跨工况指标：`aggregate` 取 `final`（默认）、`mean`、`rms`、`min`、`max`、`peakToPeak`、`absoluteMax`、`first`；`relativeTo` 为 `A` / `B`（默认 `B`） |
| `window`                          | 可选时间窗口（见 §1.1）；缺省取整段运行                                                                                                              |
| `min` / `max` / `weight` / `unit` | 合格下限 / 上限（含边界，都缺省时仅要求结果有限）、权重（默认 1）、展示单位                                                                          |

### 2.1 基础与波形指标

| type                 | 计算口径                                                                                                                        | 默认单位 |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `first` / `final`    | 窗口内首个 / 最后一个有限采样值                                                                                                 | —        |
| `min` / `max`        | 窗口内最小 / 最大值                                                                                                             | —        |
| `peakToPeak`         | `max - min`                                                                                                                     | —        |
| `absoluteMax`        | `max(abs(min), abs(max))`                                                                                                       | —        |
| `mean` / `rms`       | 窗口内均值 / 有效值                                                                                                             | —        |
| `acRms`              | `sqrt(max(0, rms² - mean²))`，去直流后的有效值                                                                                  | —        |
| `frequencyHz`        | 复用 `measureChannel`：中点阈值 + 5% 峰峰值迟滞 + 线性插值；不足两次穿越 / 近似直流返回 `null`；`details` 给出方法与 period     | `Hz`     |
| `period`             | `1 / frequencyHz`                                                                                                               | `s`      |
| `thd`                | Hann 窗谐波分析；总谐波失真 = 除基波外各次谐波幅值平方和开根 / 基波幅值；`details` 给出基波、`harmonics`（主要 5 项）与有效窗口 | `%`      |
| `harmonicContent`    | 指定 `order` 次谐波相对基波的百分比（`order` 必填，>=2）                                                                        | `%`      |
| `harmonicFrequency`  | `minOrder..maxOrder` 范围内幅值最大的非基波谐波的频率（Hz）；`details` 附阶次与含有率                                           | `Hz`     |
| `rmsRatio`           | `rms(signal) / rms(reference)`（`reference` 必须为参考信号）；分母为 0 返回 `null`                                              | —        |
| `phaseDifferenceDeg` | 同一 Hann 窗单频点 DFT 的 `angle(signal) - angle(reference)`，归一化到 `[-180, 180]`；正值表示 `signal` 超前                    | `°`      |
| `power`              | `mean(voltage * current)` 窗口平均有功功率；`voltage` / `current` 为独立信号字段                                                | `W`      |
| `powerFactor`        | `mean(v * i) / (rms(v) * rms(i))`，保留功率符号；分母为 0 返回 `null`；`details` 附有功 / 视在功率                              | —        |
| `efficiency`         | `Pout / Pin`，`Pin = mean(input.voltage * input.current)`，`Pout` 同理；输入功率为 0 返回 `null`                                | —        |
| `rmsError`           | `sqrt(mean((signal - reference)^2))`                                                                                            | —        |
| `maxAbsError`        | `max(abs(signal - reference))`                                                                                                  | —        |
| `meanError`          | `mean(signal - reference)`，有符号                                                                                              | —        |
| `steadyStateError`   | `abs(mean(signal - reference))`；稳态误差配合 `window` 取末段窗口                                                               | —        |
| `overshoot`          | 阶跃超调百分比：`max(0, 峰值超过 reference 的部分) / abs(reference - initial) * 100`；参考信号取窗口末值                        | `%`      |
| `riseTime`           | 从阶跃 10% 到 90% 的上升时间，秒                                                                                                | `s`      |
| `settlingTime`       | 信号最后一次离开 `reference ± 误差带` 之后进入稳态带的首个采样时刻（相对仿真起点，秒）                                          | `s`      |

### 2.2 表达式指标 `expression`

```json
{
  "id": "efficiency",
  "type": "expression",
  "expr": "mean(vout*iout) / mean(vin*iin)",
  "vars": { "vin": "src.v", "iin": "src.i", "vout": "plant.v_out", "iout": "plant.i_out" },
  "min": 0.85,
  "max": 1.0
}
```

- 变量解析优先级：`vars` > 工程顶层 `signals` 别名；未在 `vars` 中声明的别名只要在表达式中出现就会自动解析；标识符规则 `[A-Za-z_][A-Za-z0-9_]*`；
- 不使用 `eval` / `new Function` 执行用户表达式；支持语法：数字、变量（时间序列）、`+ - * / ^`、括号、一元正负；
- 聚合函数（序列 → 标量）：`mean`、`rms`、`acRms`、`min`、`max`、`first`、`final`、`peakToPeak`、`absoluteMax`；
- 标量 / 逐点函数：`abs`、`sqrt`、`ln`、`exp`、`pow`、`clamp(x, lo, hi)`、`min(a,b)`、`max(a,b)`（`min` / `max` 单参数且为序列时为聚合，双参数时为标量或逐点取小 / 取大）；常量 `pi`；
- 序列运算按相同 tick 网格对齐，标量自动广播；最终结果必须为标量；
- 表达式解析失败、未知变量 / 函数、参数数量错误、结果仍为序列属于 **config 错误**（带指标 id 与原因）；除零或 NaN / Infinity 结果为 `value: null` 并给出 `note`；
- 限制：表达式长度 ≤ 2000 字符、token ≤ 300、嵌套深度 ≤ 32。

### 2.3 跨工况指标

```json
{
  "id": "load_regulation",
  "type": "scenarioErrorPercent",
  "scenarioA": "full_load",
  "scenarioB": "no_load",
  "signal": "Uo",
  "aggregate": "final",
  "window": { "lastSeconds": 0.05 },
  "relativeTo": "B",
  "max": 0.5
}
```

- `scenarioA` / `scenarioB` 必须是 testbench 中已定义的工况且不相同；每个工况至少需要一个跨工况指标引用；
- 取值信号：`signal` 同时用于两侧，或分别用 `signalA` / `signalB`；每侧对各自工况的采样序列按 `window` 截取后用 `aggregate` 取代表值 `valueA` / `valueB`；
- 计算：
  - `scenarioDifference`：`valueA - valueB`（有符号）；
  - `scenarioRatio`：`valueA / valueB`（分母为 0 返回 `null`）；
  - `scenarioErrorPercent`：`abs(valueA - valueB) / abs(valueRef) * 100`，`valueRef` 由 `relativeTo` 选择 A 或 B（默认 B）；
- 结果出现在顶层 `crossMetrics`（含 `scenarioA / scenarioB / valueA / valueB / details`），不重复写入各工况 `metrics`；违例带 `scenarioA / scenarioB`；权重只计一次并计入总分；
- 典型用途：负载调整率 / 电压调整率（`scenarioErrorPercent`）、均流比例误差（`rmsRatio` 或 `expression`）、模式切换前后差值（`scenarioDifference`）。

### 2.4 保护 / 恢复指标

| type           | 计算口径                                                                                                                                                                                                   | 默认单位 |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `tripTime`     | 触发 / 保护信号首次满足边沿穿越 `level` 的时刻（秒，窗口内线性插值）；首个采样已处于触发态时返回首采样时刻；未触发返回 `null` 并说明                                                                       | `s`      |
| `tripPeak`     | 从窗口起点到首次触发采样（包含触发采样）之间 `signal` 的最大绝对值（`absolute: false` 时为带符号最大值）；需要 `tripSignal`；未触发返回 `null`                                                             | —        |
| `recoveryTime` | 从触发时刻（`trigger` 信号首次穿越，缺省为窗口起点）到 `signal` 进入 `reference ± 误差带` 并保持到窗口结束的时间（秒）；`tolerance` / `tolerancePercent` 默认相对阶跃 2%；未触发或未恢复返回 `null` 并说明 | `s`      |

### 2.5 评估与得分规则

- 指标值无法计算时 `value: null`、`passed: false`，`violations` 中给出原因；通过指标得 1，未通过得 0；
- `score = 100 * 通过指标权重和 / 总权重`（跨工况指标权重只计一次），四舍五入到 2 位小数；
- `violations` 记录 `scenarioId? / scenarioA? / scenarioB? / metricId / limit / bound / value / excess / reason?`；`excess` 为超出合格线的原始差值；
- 任一工况出现错误或任一指标未通过时整体 `passed: false`；出现错误时整体 `score: 0`；
- 结果 JSON 顶层包含 `failureKind`、`failureMessage?`、`errors: [{ scenarioId?, kind, message }]`、`crossMetrics`，工况级包含 `events`、`errorKind?`；指标结果可含 `details`（有效窗口、基波、谐波、功率分量等）。

## 3. 命令行评估、事件与查询

### 3.1 `--evaluate`

```bash
npm run sim -- -p project.json --evaluate --json eval.json --quiet
npm run sim -- -p project.json --testbench goals.json --evaluate --quiet
npm run sim -- -p project.json --evaluate --events events.json --at-tick 40:load.current=5 --quiet
```

`--evaluate` 的输出 JSON：

```json
{
  "project": "...",
  "projectName": "...",
  "name": "测试台名称",
  "tickRate": 20000,
  "passed": false,
  "failureKind": "metric",
  "score": 75,
  "violationExcess": 0.5,
  "scenarios": [
    {
      "id": "default",
      "passed": false,
      "score": 75,
      "metrics": [
        { "id": "final", "type": "final", "value": 6, "passed": true, "weight": 3, "score": 1 },
        {
          "id": "err",
          "type": "rmsError",
          "value": 1,
          "passed": false,
          "weight": 1,
          "max": 0.5,
          "excess": 0.5
        }
      ],
      "violations": [],
      "events": { "total": 0, "applied": 0, "occurrences": 0, "items": [] }
    }
  ],
  "crossMetrics": [],
  "violations": [
    {
      "scenarioId": "default",
      "metricId": "err",
      "limit": "max",
      "bound": 0.5,
      "value": 1,
      "excess": 0.5
    }
  ],
  "errors": []
}
```

失败分类与返回码：

| `failureKind` | 返回码 | 含义                                                          |
| ------------- | ------ | ------------------------------------------------------------- |
| `none`        | `0`    | 全部指标通过                                                  |
| `metric`      | `1`    | 运行正常完成，但存在指标未达标 / 无法计算                     |
| `config`      | `2`    | 用法、工程格式 / 校验 / 编译、testbench 配置 / 表达式配置错误 |
| `runtime`     | `3`    | 仿真运行错误（NaN / Inf、块异常等）                           |

- 配置错误 / 运行错误 / 指标未达标都会尽量写出结果 JSON；配置错误优先于运行错误，运行错误优先于指标失败；
- 工况级 `errorKind: "config" | "runtime"`；`--sweep` 候选失败包含 `errorKind`。

### 3.2 `--sweep`

```bash
npm run sim -- -p project.json --sweep pi.kp=1,2,4 --sweep pi.ki=10..100:30 --json sweep.json --quiet
npm run sim -- -p project.json --sweep mode='["sine","square"]' --quiet
npm run sim -- -p project.json --sweep pi.kp=1..5:0.5 --events events.json --json sweep.json --quiet
```

- 语法：`path=值1,值2`、`path=起..止:步长`（步长缺省 1）或 `path=[JSON 数组]`；同一路径不能重复扫描；候选数量上限 `5000`；
- 每个候选独立克隆工程、应用覆盖、应用 CLI 事件（以及 testbench / scenario 事件），编译并运行；
- 有 testbench（工程内嵌或 `--testbench`）时按 `passed → score → violationExcess → 生成顺序` 排序输出 `evaluation`；无 testbench 时按生成顺序输出 `signals`、`summary` 与 `events`；
- 输出 JSON 顶层：`{ project, projectName, name, tickRate, sweep: { mode, axes, total, elapsedMs }, candidates: [...] }`；候选含 `rank / index / assignments / ok / error? / errorKind?`；
- 返回码：至少一个候选成功为 `0`，全部失败为 `1`；用法 / 路径错误为 `2`。

### 3.3 参数覆盖路径（`--set` / `--sweep` / 事件 action / scenario.overrides 共用）

| 路径                                        | 作用                                                                |
| ------------------------------------------- | ------------------------------------------------------------------- |
| `blockId.param`                             | 顶层块 `params.param`（组件实例参数同样用实例块 id）                |
| `blockId.inputValues.port`                  | 顶层块未连接输入的设定值（值必须是有限数值）                        |
| `instance:<instanceId>.<param>`             | 已有函数实例 `functionInstances[*].initArgs`                        |
| `function:<moduleId>#<instanceId>.<param>`  | 函数实例 `initArgs`；实例不存在时自动创建                           |
| `component:<componentId>.<blockId>.<param>` | 组件定义内部块的 `params`（事件运行时映射到所有已实例化的运行时块） |

值按 JSON 解析；无法解析为 JSON 时作为普通字符串（如 `sine`）。运行时事件修改 `blockId.param` / `inputValues` / `initArgs` / `component:` 均不重置 tick。

### 3.4 CLI 事件参数

```bash
# 普通单次运行也可注入事件（不自动执行 testbench 事件）
npm run sim -- -p project.json -n 40000 \
  --at-tick 0:val.u=0 \
  --at-tick 4000:load.current=5 \
  --at-seconds 1.2:fault.short=0 \
  --summary --json result.json --trace trace.json --quiet

# 复杂条件 / 事件链 / 多 action 使用事件文件
npm run sim -- -p project.json -s 1.5 --events events.json --evaluate --json eval.json --quiet
```

- `--events <file.json>` 文件格式 `{ "events": [...] }`，与 testbench.events / scenario.events 使用同一 schema；
- `--at-tick <tick>:<path>=<value>`、`--at-seconds <秒>:<path>=<value>` 为单 action 内联语法，可重复；`<path>=<value>` 解析规则与 `--set` 相同（路径可以包含 `component:` / `function:` 等冒号）；
- 作用范围：普通单次运行执行 CLI 内联与 `--events` 事件；`--evaluate` / `--sweep` 执行 CLI 事件并与 testbench / scenario 事件合并；`--events` / `--at-*` 不能与 `--audit-layout` / `--list-signals` / `--validate` 等只读命令同用；
- 普通运行与评估结果均带 `events: { total, applied, occurrences, items, truncated? }`；`items` 记录 `id / source / triggerKind / triggerTick / effectiveTick / actions / triggeredBy? / condition?`；trace 的 `events` 增加 `kind: "parameterChange"` 记录。

### 3.5 `--summary / --measure` 测量摘要

```bash
npm run sim -- -p project.json -s 2 --signal gain.y --summary --json result.json --quiet
npm run sim -- -p project.json -s 0.1 --signal src.y --measure --quiet
```

- 每 tick 采样一次（不受 `--sample-every` 影响），复用示波器测量算法；`signal` 支持别名，输出键为规范化运行时 id；
- `--json` 输出 `measurements`，每个信号包含：
  - 基础：`min / max / peakToPeak / mean / rms / first / last / change / sampleCount`；
  - 增强：`absoluteMax`、`acRms`（去直流有效值）、`crestFactor`（峰值因数 = absoluteMax / rms）；
  - 频率：`frequencyHz / periodSeconds / frequencyMethod: "midpoint-hysteresis" / frequencyReliable`；算法为窗口 min/max 中点阈值 + 5% 峰峰值迟滞 + 线性插值，至少需要两次穿越；近似直流、幅值过低或不足两个周期时不可靠 / 返回 `null`；
  - 谐波：检测到稳定频率时计算 `thdPercent` 与 `harmonics`（不含基波、按含有率排序最多 5 项）；非周期 / 采样不足时为 `null` / `[]`；
  - 包络：`rmsEnvelope: { min, max, mean, ripplePercent }`（按一个基波周期的滑动 RMS；`ripplePercent = (max - min) / mean * 100`，mean ≤ 0 时为 `null`）；无稳定频率时为 `null`；
- `--quiet` 且未指定 `--json` 时把完整结果 JSON 打印到标准输出；非 `--quiet` 输出可读摘要。

### 3.6 `--trace` 运行诊断

```bash
npm run sim -- -p project.json -n 40000 --trace trace.json \
  --trace-tick 0 --trace-from 0 --trace-to 200 --trace-every 10 \
  --trace-signal Uo --trace-max-snapshots 200 --json result.json
```

输出 JSON 字段：

- `executionOrder`：按拓扑序排列的每 tick 执行块（`order / id / name / type / scopeGated`）；`constexprBlocks` 单独列出；
- `blocks[id]`：`executions`、`frozenCount`、`firstFrozen`（含触发门控 `gateValues`）、`lastExecution`（输入 / 输出）；
- 异常摘要：`saturation`（`saturation` 块实际限幅次数与首次 / 末次样本）、`nearZeroDivisor`（`divide` 分母绝对值 ≤ 1e-12 的次数与样本）；
- `events`：按 tick 排序的首次异常事件（`frozen / saturation / nearZeroDivisor / parameterChange`）与 `runtimeError`；
- `tickSnapshots`：指定 tick 内逐块记录 `executed / frozen / reason / gateValues / inputs / outputs`；冻结块 `inputs: null`；
- 快照 tick 选择：`--trace-tick` 显式指定（可重复）与 `--trace-from / --trace-to / --trace-every` 区间采样合并去重；默认最大 200 个快照，超过时返回用法错误（`--trace-max-snapshots` 可调整）；
- `--trace-signal <blockId.port|别名>`（可重复）：只保留选中运行时信号的输出端口值；块输入仅保留来自选中信号的连接；没有匹配端口的块仍保留执行 / 冻结状态记录（`outputs` 为空对象）；异常事件摘要仍覆盖所有块；
- `signalFilter` 记录过滤后的信号列表（无过滤为 `null`）；`snapshotPolicy` 记录 `requested / requestedTicks / maxSnapshots / captured / truncated: false`；
- 运行出现 NaN / Inf 或块异常时仍写出 trace，包含 `runtimeError` 与 `errors` 中的运行错误事件。

### 3.7 结构化查询与校验命令

统一支持 `--json <文件>` 或 `--quiet` 直接输出 JSON：

| 命令                          | 输出                                                                                                                                                              |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--validate [--audit-layout]` | `{ project, name, ok, formatErrors, issues, compile: { ok, simulation, issues }, layout?, presentation, groups, signals, testbench }`；返回码 0 无错误 / 1 有错误 |
| `--list-signals`              | 带 `--json` 或 `--quiet` 时输出数组 `[{ signal, alias, aliases, blockId, blockName, blockType, port, portLabel, kind, unit }]`；否则保留文本列表                  |
| `--list-functions`            | `{ functions: [{ id, name, source: "builtin" \| "project", description, params, methods, getter }] }`；无 `-p` 时列内置模块，带 `-p` 时合并工程自定义模块         |
| `--describe-block <type>`     | `{ block: { type, label, category, description, inputs, outputs, defaultParams, fields, ... } }`；类型不存在返回 1                                                |

- `--list-functions` 与 `--describe-block` 不需要 `--project`；其余命令需要 `-p`；
- `--validate` 会执行 `decodeProject` → `hydrateBuiltinProject` → `applyOverrides` → `compileProject`；指定 `--audit-layout` 时同时附加布局问题。

## 4. AI 调参流程建议

1. **读目标**：先确认 `testbench.metrics`、工况、事件与权重；若用户只给文字目标，先补全 `testbench` 并与用户确认指标口径（例如 THD 的基波频率、调整率的口径与参考工况）。
2. **先校验**：用 `--validate --json --quiet` 或 `--audit-layout --quiet` 排除格式、校验、布局问题；再用 `--evaluate` 获取基准得分与违例。
3. **小步实验**：用 `--sweep` 粗扫定位参数区间，再缩小范围细扫；用 `--at-tick / --events` 复现负载阶跃、输入跳变、短路、模式切换等动态工况。
4. **看违例与细节**：根据 `violations` 的 `metricId / limit / excess` 与指标 `details`（有效窗口、基波、谐波、功率分量）决定下一步；不要只看总分。
5. **查原因**：波形或数值异常时用 `--summary` 看统计、用 `--trace --trace-from/--trace-to/--trace-every --trace-signal` 看逐块执行、冻结 / 跳过原因、饱和 / 近零除事件与参数修改事件。
6. **保持安全**：只改用户允许的参数，优先通过 `overrides / --set / 事件` 修改；不要为了通过指标擅自改拓扑、触发关系或内置定义。调参完成后返回修改后的完整工程 JSON 或明确的参数改动清单与评估结果。

## 5. 最小示例工程与预期输出

完整可运行示例见 [`../examples/`](../examples/README.md)：

- `control-flow-demo.json`：控制展示模式、`groups` / `role` / `comment` / `signals` 别名与评估；
- `metrics-demo.json`：功率、功率因数、效率、表达式、相位差、THD、谐波含有率与 RMS 比例；
- `cross-scenario-demo.json`：多工况负载调整率（`scenarioDifference / scenarioRatio / scenarioErrorPercent`）；
- `events-demo.json`：定时事件、`tripTime` / `tripPeak` 与 `lastSeconds` 窗口。
