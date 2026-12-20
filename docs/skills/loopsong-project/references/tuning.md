# 设计目标、评估与 AI 调参

> 对应命令行能力：`--evaluate`、`--sweep`、`--summary / --measure`、`--trace`。用于在 LoopSong 仓库环境中让 AI 按目标指标迭代参数、批量实验并定位问题；所有命令最终仍只读 / 写本地工程 JSON 与结果文件。

## 1. 设计目标（testbench）

在工程 JSON 根节点添加可选的 `testbench` 字段，用来描述验收工况、观测信号、指标与合格线。`testbench` 不影响浏览器中的正常仿真，但会被 `decodeProject` 校验。

```json
{
  "testbench": {
    "name": "增益验收",
    "seconds": 0.05,
    "scenarios": [
      { "id": "low", "name": "低增益", "params": { "gain": { "k": 2 } } },
      { "id": "normal", "seconds": 0.02, "params": { "gain": { "k": 3 } } }
    ],
    "metrics": [
      { "id": "final", "type": "final", "signal": "gain.y", "min": 3, "max": 7, "weight": 2 },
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
| `metrics`              | 必需，1–200 项指标；`id` 可选但给出时必须唯一                      |

工况（scenario）可覆盖：

- `params`：`{ "blockId": { "paramId": value } }`，覆盖顶层块 / 组件实例 / 组件内部绑定前的实例参数；
- `inputValues`：`{ "blockId": { "portId": number } }`，覆盖未连接输入的设定值；
- `functionInstances`：`{ "instanceId": { "paramId": value } }`，覆盖已存在函数实例的 `initArgs`；
- `seconds` / `ticks`：该工况的时长；优先级为命令行 `-n/-s` > 工况 > testbench > 默认 1 秒。

### 1.1 指标定义

每条指标通用字段：

| 字段                             | 说明                                                                                |
| -------------------------------- | ----------------------------------------------------------------------------------- |
| `id`                             | 可选，结果中的指标名；省略时自动生成                                                |
| `type`                           | 指标类型，见下表                                                                    |
| `signal`                         | 观测信号，运行时 id `blockId.port`（组件内部块如 `inst::gain.y`）                   |
| `reference`                      | 误差 / 阶跃指标的目标值：数值常量或参考信号 `blockId.port`；误差类与阶跃类必需      |
| `window`                         | 可选 `{ "fromSeconds": 0, "toSeconds": 0.1 }`，只统计时间窗口内样本；缺省为整段运行 |
| `min` / `max`                    | 合格下限 / 上限（含边界）；都没有时仅要求指标可计算且为有限值                       |
| `weight`                         | 权重，默认 1；用于加权得分                                                          |
| `unit`                           | 可选，结果展示单位                                                                  |
| `fundamentalHz`                  | `thd` 必需，基波频率（Hz）                                                          |
| `tolerance` / `tolerancePercent` | `settlingTime` 误差带：绝对误差或相对阶跃幅度的百分比（默认 2%）                    |
| `initial`                        | 可选，阶跃指标初始值；缺省取窗口内信号首个采样值                                    |

支持的 `type`：

| type               | 计算方式                                                                                                | 默认单位 |
| ------------------ | ------------------------------------------------------------------------------------------------------- | -------- |
| `first` / `final`  | 窗口内首个 / 最后一个有限采样值                                                                         | —        |
| `min` / `max`      | 窗口内最小 / 最大值                                                                                     | —        |
| `peakToPeak`       | `max - min`                                                                                             | —        |
| `absoluteMax`      | `max(\|min\|, \|max\|)` 的绝对值最大者                                                                  | —        |
| `mean` / `rms`     | 窗口内均值 / 有效值                                                                                     | —        |
| `thd`              | 复用示波器 Hann 窗谐波分析计算总谐波失真（除基波外各次谐波幅值平方和开根 / 基波幅值）                   | `%`      |
| `rmsError`         | `sqrt(mean((signal - reference)^2))`                                                                    | —        |
| `maxAbsError`      | `max(\|signal - reference\|)`                                                                           | —        |
| `meanError`        | `mean(signal - reference)`，有符号                                                                      | —        |
| `steadyStateError` | `\|mean(signal - reference)\|`；稳态误差请配合 `window` 取末段窗口                                      | —        |
| `overshoot`        | 阶跃超调百分比：`max(0, 峰值超过 reference 的部分) / \|reference - initial\| * 100`；参考信号取窗口末值 | `%`      |
| `riseTime`         | 从阶跃 10% 到 90% 的上升时间，秒                                                                        | `s`      |
| `settlingTime`     | 信号最后一次离开 `reference ± 误差带` 之后进入稳态带的首个采样时刻（相对仿真起点，秒）                  | `s`      |

评估与得分规则：

- 指标值无法计算（窗口无样本、缺 `fundamentalHz`、阶跃未达到阈值等）时 `value: null`、`passed: false`，`violations` 中给出原因；
- 单项指标通过得 `1`，否则 `0`；`score = 100 * 通过指标权重和 / 总权重`，四舍五入到 2 位小数；
- `violations` 记录每个违例的 `scenarioId / metricId / limit / bound / excess`；`excess` 为超出合格线的原始差值；
- 任一工况出现运行错误或任一指标未通过时整体 `passed: false`；运行出错时整体 `score: 0`。

## 2. 命令行评估与参数扫描

### 2.1 `--evaluate`

```bash
# 使用工程内嵌 testbench
npm run sim -- -p project.json --evaluate --json eval.json --quiet

# 使用外部 testbench 文件（覆盖工程内嵌配置）
npm run sim -- -p project.json --testbench goals.json --evaluate --quiet

# 覆盖工况时长
npm run sim -- -p project.json --evaluate -s 0.5 --json eval.json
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
  "errors": [],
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
      "violations": []
    }
  ],
  "violations": [
    {
      "scenarioId": "default",
      "metricId": "err",
      "limit": "max",
      "bound": 0.5,
      "value": 1,
      "excess": 0.5
    }
  ]
}
```

失败分类与返回码：

| `failureKind` | 返回码 | 含义                                             |
| ------------- | ------ | ------------------------------------------------ |
| `none`        | `0`    | 全部指标通过                                     |
| `metric`      | `1`    | 运行正常完成，但存在指标未达标 / 无法计算        |
| `config`      | `2`    | 用法、工程格式 / 校验 / 编译、testbench 配置错误 |
| `runtime`     | `3`    | 仿真运行错误（NaN / Inf、块异常等）              |

- 结果 JSON 顶层包含 `failureKind`、`failureMessage`（如有）与 `errors: [{ scenarioId?, kind, message }]`；工况级包含 `errorKind: "config" | "runtime"`；
- 配置错误 / 运行错误 / 指标未达标都会尽量写出结果 JSON，便于读取原因；
- `--sweep` 候选失败包含 `errorKind: "config" | "runtime"`；`--evaluate` 的配置错误码优先于运行错误码，运行错误优先于指标失败。

### 2.2 `--sweep`

```bash
# 列表、数值范围与 JSON 数组三种取值语法，可重复 --sweep 形成笛卡尔积
npm run sim -- -p project.json --sweep pi.kp=1,2,4 --sweep pi.ki=10..100:30 --json sweep.json --quiet
npm run sim -- -p project.json --sweep mode='["sine","square"]' --quiet

# 工程含 testbench 时自动按评估结果排序；否则按信号测量摘要输出
npm run sim -- -p project.json --sweep pi.kp=1..5:0.5 --sweep pi.ki=20,40,80 --json sweep.json --quiet
```

- 语法：`path=值1,值2`、`path=起..止:步长`（步长缺省 1）或 `path=[JSON 数组]`；同一路径不能重复扫描；
- 候选数量上限 `5000`；超过上限会报用法错误；
- 每个候选独立克隆工程、应用覆盖、编译并运行；单个候选编译 / 运行失败记录在候选的 `error` 字段并继续其它候选；
- 有 testbench（工程内嵌或 `--testbench`）时，每候选输出 `passed / score / violationExcess / evaluation`，排序规则为：成功优先 → 通过优先 → `score` 高优先 → `violationExcess` 小优先 → 生成顺序；
- 没有 testbench 时按生成顺序输出每个候选的 `signals`（最终值）与 `summary`（所选信号测量摘要）；
- 输出 JSON 顶层：`{ project, projectName, name, tickRate, sweep: { mode, axes, total, elapsedMs }, candidates: [...] }`；候选含 `rank / index / assignments / ok ...`；
- 返回码：至少一个候选成功为 `0`，全部失败为 `1`；用法 / 路径错误为 `2`。

### 2.3 参数覆盖路径

`--set` 与 `--sweep` 共用同一套路径语法：

| 路径                                        | 作用                                                 |
| ------------------------------------------- | ---------------------------------------------------- |
| `blockId.param`                             | 顶层块 `params.param`（组件实例参数同样用实例块 id） |
| `blockId.inputValues.port`                  | 顶层块未连接输入的设定值（值必须是有限数值）         |
| `instance:<instanceId>.<param>`             | 已有函数实例 `functionInstances[*].initArgs`         |
| `function:<moduleId>#<instanceId>.<param>`  | 函数实例 `initArgs`；实例不存在时自动创建            |
| `component:<componentId>.<blockId>.<param>` | 组件定义内部块的 `params`                            |

值按 JSON 解析；无法解析为 JSON 时作为普通字符串（如 `sine`）。

### 2.4 `--summary / --measure` 测量摘要

```bash
npm run sim -- -p project.json -s 2 --signal gain.y --summary --json result.json --quiet
npm run sim -- -p project.json -s 0.1 --signal src.y --measure --quiet
```

- 采样每 tick 一次（不受 `--sample-every` 影响），复用示波器测量算法；
- `--json` 输出增加 `measurements`：每个信号包含 `min / max / peakToPeak / mean / rms / frequencyHz / periodSeconds / first / last / change / sampleCount`；
- `--quiet` 且未指定 `--json` 时把完整结果 JSON 打印到标准输出，适合脚本或 AI 直接解析；
- 非 `--quiet` 时输出一行可读摘要。

### 2.5 `--trace` 运行诊断

```bash
npm run sim -- -p project.json -n 40000 --trace trace.json --trace-tick 0 --trace-tick 120 --json result.json
```

输出 JSON 摘要（`--quiet` 不打印额外提示）：

- `executionOrder`：按拓扑序排列的每 tick 执行块（`order / id / name / type / scopeGated`）；`constexprBlocks` 单独列出；
- `blocks[id]`：`executions`、`frozenCount`、`firstFrozen`（含触发门控 `gateValues`：信号名 + 数值）、`lastExecution`（输入 / 输出）；
- 异常摘要：`saturation`（`saturation` 块实际限幅次数与首次 / 末次样本）、`nearZeroDivisor`（`divide` 分母绝对值 ≤ 1e-12 的次数与首次 / 末次样本）；
- `events`：按 tick 排序的首次异常事件列表（`frozen / saturation / nearZeroDivisor / runtimeError`）；
- `tickSnapshots`：`--trace-tick <tick>` 指定的 tick 内逐块记录 `executed / frozen / reason / gateValues / inputs / outputs`；冻结块 `inputs: null`（不读取输入）；
- 运行出现 NaN / Inf 或块异常时仍会写出 trace，包含 `runtimeError` 与 `events` 中的 `runtimeError` 事件。

## 3. AI 调参流程建议

1. **读目标**：先确认 `testbench.metrics` 与工况；若用户只给文字目标，先补全 `testbench` 并与用户确认指标口径。
2. **小步实验**：用 `--evaluate` 验证可编译与基准得分；用 `--sweep` 做粗扫定位参数区间，再缩小范围细扫。
3. **看违例**：根据 `violations` 的 `metricId / limit / excess` 与各指标原始值决定下一步；不要只看总分。
4. **查原因**：波形或数值异常时用 `--summary` 看统计、用 `--trace --trace-tick` 看逐块执行、冻结 / 跳过原因与饱和 / 近零除事件。
5. **保持安全**：只改用户允许的参数，优先只通过 `--set` 或工程 JSON 参数修改；不要为了通过指标擅自改拓扑、触发关系或内置定义。调参完成后返回修改后的完整工程 JSON 或明确的参数改动清单与评估结果。
