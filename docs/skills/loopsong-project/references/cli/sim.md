# sim：仿真运行

> `sim` 模块负责运行工程、导出信号、输出测量摘要与 trace。参数覆盖路径见 [`overrides.md`](overrides.md)，事件语法见 [`../events.md`](../events.md)，返回码见 [`overview.md`](overview.md)。

## 1. `sim run`

```bash
npm run sim -- sim run -p project.json -s 2 --signal gain.y --csv out.csv --json result.json
npm run sim -- sim run -p project.json -n 40000 --at-tick 4000:load.current=5 --events events.json --json result.json
```

| 选项                            | 说明                                                                                        |
| ------------------------------- | ------------------------------------------------------------------------------------------- |
| `--project, -p <文件>`          | 工程 JSON 路径（必填）                                                                      |
| `--ticks, -n <整数>`            | 运行指定 tick 数（与 `--seconds` 二选一；都不写时默认 1 秒）                                |
| `--seconds, -s <秒>`            | 运行指定秒数，按工程 `tickRate` 换算（与 `--ticks` 二选一）                                 |
| `--signal <blockId.port\|别名>` | 指定导出信号，可重复；组件内部块用运行时 id（如 `inst::gain.y`）；不能与 `--scope` 同时使用 |
| `--scope <scopeId>`             | 用指定示波器的通道作为默认信号；不能与 `--signal` 同时使用                                  |
| `--sample-every <整数>`         | CSV 采样间隔 tick，默认 1                                                                   |
| `--csv <文件>`                  | 导出 `tick,time,信号...` CSV                                                                |
| `--json <文件>`                 | 导出结果 JSON（最终值；带 `--summary` 时附 `measurements`，带事件时附 `events`）            |
| `--summary, --measure`          | 计算所选信号测量摘要（等价于 `sim summary`）                                                |
| `--trace <文件>`                | 同时导出运行诊断（等价于 `sim trace --trace <文件>`）                                       |
| `--set <path=值>`               | 覆盖参数，可重复；路径格式见 [`overrides.md`](overrides.md)                                 |
| `--events <文件>`               | 事件文件 `{ "events": [...] }`，与 testbench 事件共用 schema                                |
| `--at-tick <tick>:<path>=<值>`  | 内联事件：指定 tick 执行前修改参数，可重复                                                  |
| `--at-seconds <秒>:<path>=<值>` | 内联事件：换算为 `round(秒*tickRate)` tick 执行前修改参数，可重复                           |
| `--quiet`                       | 只输出错误与最终文件信息；`--summary` 且无 `--json` 时把完整结果 JSON 打印到标准输出        |

行为约定：

- `--ticks N` 在不设置 `--sample-every` 时 CSV 有 N 行数据（表头另计）；设置 `--sample-every k` 时每 k 个 tick 采样一次，行数约为 `ceil(N/k)`，每个采样点对应执行后的 tick。
- 事件只允许参数类路径，不允许改变拓扑 / 连线 / 类型 / `constexpr`；动作不重置 tick。
- 结果 JSON 顶层：`{ project, projectName, name, tick, time, tickRate, signals, measurements?, events? }`。

## 2. `sim summary`

```bash
npm run sim -- sim summary -p project.json -s 0.1 --signal src.y --quiet
npm run sim -- sim summary -p project.json -s 2 --signal gain.y --json result.json --quiet
```

自动开启测量摘要（等价于 `sim run --summary`），其余选项同 `sim run`。

- 每 tick 采样一次（不受 `--sample-every` 影响），复用示波器测量算法；`signal` 支持别名，输出键为规范化运行时 id；
- `--json` 输出 `measurements`，每个信号包含：
  - 基础：`min / max / peakToPeak / mean / rms / first / last / change / sampleCount`；
  - 增强：`absoluteMax`、`acRms`（去直流有效值）、`crestFactor`（峰值因数 = absoluteMax / rms）；
  - 频率：`frequencyHz / periodSeconds / frequencyMethod: "midpoint-hysteresis" / frequencyReliable`；算法为窗口 min/max 中点阈值 + 5% 峰峰值迟滞 + 线性插值，至少需要两次穿越；近似直流、幅值过低或不足两个周期时不可靠 / 返回 `null`；
  - 谐波：检测到稳定频率时计算 `thdPercent` 与 `harmonics`（不含基波、按含有率排序最多 5 项）；非周期 / 采样不足时为 `null` / `[]`；
  - 包络：`rmsEnvelope: { min, max, mean, ripplePercent }`（按一个基波周期的滑动 RMS；`ripplePercent = (max - min) / mean * 100`，mean ≤ 0 时为 `null`）；无稳定频率时为 `null`；
- `--quiet` 且未指定 `--json` 时把完整结果 JSON 打印到标准输出；非 `--quiet` 输出可读摘要。

## 3. `sim trace`

```bash
npm run sim -- sim trace -p project.json -n 40000 --trace trace.json \
  --trace-tick 0 --trace-from 0 --trace-to 200 --trace-every 10 \
  --trace-signal Uo --trace-max-snapshots 200 --json result.json
```

`--trace <文件>` 必填；其余选项同 `sim run`。trace 选项：

| 选项                                  | 说明                                                       |
| ------------------------------------- | ---------------------------------------------------------- |
| `--trace <文件>`                      | 写出 trace JSON 文件                                       |
| `--trace-tick <tick>`                 | 与 `--trace` 配合，记录指定 tick 的逐块输入 / 输出，可重复 |
| `--trace-from/--trace-to <tick>`      | 快照区间（含端点，默认 0 .. 最后一个 tick）                |
| `--trace-every <n>`                   | 区间内每 n 个 tick 记录一个快照，默认 1                    |
| `--trace-signal <blockId.port\|别名>` | 只保留指定信号的端口值，可重复                             |
| `--trace-max-snapshots <n>`           | 快照数量上限，默认 200；超过时报用法错误                   |

输出 JSON 字段：

- `executionOrder`：按拓扑序排列的每 tick 执行块（`order / id / name / type / scopeGated`）；`constexprBlocks` 单独列出；
- `blocks[id]`：`executions`、`frozenCount`、`firstFrozen`（含触发门控 `gateValues`）、`lastExecution`（输入 / 输出）；
- 异常摘要：`saturation`（`saturation` 块实际限幅次数与首次 / 末次样本）、`nearZeroDivisor`（`divide` 分母绝对值 ≤ 1e-12 的次数与样本）；
- `events`：按 tick 排序的首次异常事件（`frozen / saturation / nearZeroDivisor / parameterChange`）与 `runtimeError`；
- `tickSnapshots`：指定 tick 内逐块记录 `executed / frozen / reason / gateValues / inputs / outputs`；冻结块 `inputs: null`；
- 快照 tick 选择：`--trace-tick` 显式指定（可重复）与 `--trace-from / --trace-to / --trace-every` 区间采样合并去重；默认最大 200 个快照，超过时返回用法错误（`--trace-max-snapshots` 可调整）；
- `--trace-signal` 只保留选中运行时信号的输出端口值；块输入仅保留来自选中信号的连接；没有匹配端口的块仍保留执行 / 冻结状态记录（`outputs` 为空对象）；异常事件摘要仍覆盖所有块；
- `signalFilter` 记录过滤后的信号列表（无过滤为 `null`）；`snapshotPolicy` 记录 `requested / requestedTicks / maxSnapshots / captured / truncated: false`；
- 运行出现 NaN / Inf 或块异常时仍写出 trace，包含 `runtimeError` 与 `errors` 中的运行错误事件。
