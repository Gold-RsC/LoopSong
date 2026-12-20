# 设计目标（testbench）

> 在工程 JSON 根节点添加可选的 `testbench` 字段，描述验收工况、观测信号、指标与合格线。`testbench` 不影响浏览器正常仿真，但会被 `decodeProject` 校验。
>
> 相关文档：指标见 [`metrics.md`](metrics.md)、表达式见 [`expressions.md`](expressions.md)、跨工况见 [`cross-scenario.md`](cross-scenario.md)、事件见 [`../events.md`](../events.md)、命令行评估见 [`../cli/eval.md`](../cli/eval.md)、覆盖路径见 [`../cli/overrides.md`](../cli/overrides.md)。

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
      { "id": "final", "type": "final", "signal": "plant.y", "min": 3, "max": 7, "weight": 2 },
      { "id": "tracking", "type": "rmsError", "signal": "gain.y", "reference": 6, "max": 1 }
    ]
  }
}
```

## 1. 字段说明

| 字段                   | 说明                                                                |
| ---------------------- | ------------------------------------------------------------------- |
| `name` / `description` | 可选，测试台名称与说明                                              |
| `seconds` / `ticks`    | 可选，默认运行时长（二选一）；都未指定时默认 1 秒                   |
| `scenarios`            | 可选工况数组；缺省时只有隐式 `default` 工况；最多 50 个，`id` 唯一  |
| `events`               | 可选，所有工况共享的事件时间轴（见 [`../events.md`](../events.md)） |
| `metrics`              | 必需，1–200 项指标；`id` 可选但给出时必须唯一                       |

工况（scenario）可覆盖：

- `params`：`{ "blockId": { "paramId": value } }`，覆盖顶层块 / 组件实例 / 组件内部绑定前的实例参数；
- `inputValues`：`{ "blockId": { "portId": number } }`，覆盖未连接输入的设定值；
- `functionInstances`：`{ "instanceId": { "paramId": value } }`，覆盖已存在函数实例的 `initArgs`；
- `overrides`：`{ "path": value }`，与 `--set` 使用完全相同的路径语法（见 [`../cli/overrides.md`](../cli/overrides.md)），支持 `component:` 内部参数、`function:` / `instance:` 函数实例与 `blockId.inputValues.port`；同时存在时先应用旧字段，再按 `overrides` 声明顺序应用；
- `events`：该工况专属事件（与 `testbench.events` 和 CLI 事件合并）；
- `seconds` / `ticks`：该工况的时长；优先级为命令行 `-n/-s` > 工况 > testbench > 默认 1 秒。

初始条件通过 `overrides` 设置状态块 `initial` 参数实现（例如 `integrator.initial`、`component:user.ctrl.integrator.initial` 或 `function:<moduleId>#<id>.<param>`）；运行中的事件修改 `initial` 不会重置当前状态，只影响下一次复位。

## 2. 窗口（metric.window）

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

## 3. 评估与得分规则

- 指标值无法计算时 `value: null`、`passed: false`，`violations` 中给出原因；通过指标得 1，未通过得 0；
- `score = 100 * 通过指标权重和 / 总权重`（跨工况指标权重只计一次），四舍五入到 2 位小数；
- `violations` 记录 `scenarioId? / scenarioA? / scenarioB? / metricId / limit / bound / value / excess / reason?`；`excess` 为超出合格线的原始差值；
- 任一工况出现错误或任一指标未通过时整体 `passed: false`；出现错误时整体 `score: 0`；
- 结果 JSON 顶层包含 `failureKind`、`failureMessage?`、`errors: [{ scenarioId?, kind, message }]`、`crossMetrics`，工况级包含 `events`、`errorKind?`；指标结果可含 `details`（有效窗口、基波、谐波、功率分量等）。
