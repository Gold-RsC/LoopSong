# 命令行仿真与查询

> 对应规范第 8.9 节：`npm run sim` 校验、试跑、事件调度、导出与结构化查询。设计目标 / 指标 / 表达式 / 跨工况与 AI 调参详见 [`tuning.md`](tuning.md)。

### 8.9 命令行仿真

不启动浏览器也可以运行工程、注入事件、做批量参数实验并导出数据：

```bash
# 运行 2 秒，导出 CSV
npm run sim -- --project path/to/project.json --seconds 2 --csv out.csv

# 运行固定 tick 数并输出测量摘要
npm run sim -- -p project.json -s 0.1 --signal gain.y --summary --json result.json --quiet

# 运行时事件：内联 tick / 秒，或事件文件（at / when / after）
npm run sim -- -p project.json -n 40000 --at-tick 4000:load.current=5 --at-seconds 1.2:fault.short=0 --json result.json
npm run sim -- -p project.json -n 40000 --events events.json --trace trace.json --summary

# 参数覆盖
npm run sim -- -p project.json -n 20000 --set pi.kp=2 --set pi.ki=80 --json result.json

# 信号测量摘要 / 运行诊断 trace / 按 testbench 评估 / 参数扫描
npm run sim -- -p project.json --evaluate --json eval.json
npm run sim -- -p project.json --sweep pi.kp=1..5:0.5 --sweep pi.ki=20,40,80 --json sweep.json
npm run sim -- -p project.json --trace trace.json --trace-from 0 --trace-to 200 --trace-every 10 --trace-signal Uo

# 结构化查询 / 校验
npm run sim -- -p project.json --validate --audit-layout --json validate.json --quiet
npm run sim -- -p project.json --list-signals --json signals.json --quiet
npm run sim -- --list-functions --json functions.json --quiet
npm run sim -- --describe-block gain --json gain.json --quiet

# 布局检查
npm run sim -- -p project.json --audit-layout
```

| 参数                             | 说明                                                                                                        |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `--project, -p <文件>`           | 工程 JSON 路径（`--list-functions` / `--describe-block` 可省略）                                            |
| `--ticks, -n <整数>`             | 运行指定 tick 数（与 `--seconds` 二选一；都不写时默认 1 秒）                                                |
| `--seconds, -s <秒>`             | 运行指定秒数，按工程 `tickRate` 换算（与 `--ticks` 二选一）                                                 |
| `--csv <文件>`                   | 导出 `tick,time,信号...` CSV                                                                                |
| `--json <文件>`                  | 导出结果 JSON（最终值；`--summary` 附带测量摘要，`--evaluate` / `--sweep` 附带评估结果，查询命令输出 JSON） |
| `--signal <blockId.port>`        | 指定信号，可重复；使用运行时 id `blockId.port`，组件内部块如 `inst::gain.y`；不能与 `--scope` 同时使用      |
| `--scope <scopeId>`              | 用指定示波器的通道作为默认信号；不能与 `--signal` 同时使用                                                  |
| `--sample-every <整数>`          | CSV 采样间隔 tick，默认 1                                                                                   |
| `--summary, --measure`           | 计算所选信号测量摘要（min/max/mean/rms/acRms/峰值因数/频率/THD/谐波/RMS 包络/首末值）并写入 `--json`        |
| `--events <文件>`                | 事件文件 `{ "events": [...] }`，与 testbench 事件共用 schema；普通运行 / `--evaluate` / `--sweep` 均生效    |
| `--at-tick <tick>:<path>=<值>`   | 内联事件：指定 tick 执行前修改参数，可重复                                                                  |
| `--at-seconds <秒>:<path>=<值>`  | 内联事件：换算为 `round(秒*tickRate)` tick 执行前修改参数，可重复                                           |
| `--trace <文件>`                 | 导出结构化运行诊断：执行顺序、冻结 / 饱和 / 近零除 / 参数修改事件与快照                                     |
| `--trace-tick <tick>`            | 与 `--trace` 配合，记录指定 tick 的逐块输入 / 输出，可重复                                                  |
| `--trace-from/--trace-to <tick>` | 快照区间（含端点，默认 0 .. 最后一个 tick）                                                                 |
| `--trace-every <n>`              | 区间内每 n 个 tick 记录一个快照，默认 1                                                                     |
| `--trace-signal <blockId.port>`  | 只保留指定信号的端口值，可重复                                                                              |
| `--trace-max-snapshots <n>`      | 快照数量上限，默认 200；超过时报用法错误                                                                    |
| `--evaluate`                     | 按工程 `testbench` 或 `--testbench` 文件评估指标；返回 0 全部通过 / 1 指标失败 / 2 配置错误 / 3 运行错误    |
| `--testbench <文件>`             | 外部 testbench JSON（结构同工程 `testbench` 字段）                                                          |
| `--sweep <path=...>`             | 参数扫描，可重复；有 testbench 时按评估排序，否则输出测量摘要                                               |
| `--set <path=值>`                | 覆盖参数，可重复，值按 JSON 解析；路径格式见下方                                                            |
| `--validate`                     | 校验格式 / 语义 / 编译并输出 JSON（可加 `--audit-layout`）；返回 0 无错误 / 1 有错误                        |
| `--list-signals`                 | 列出可导出信号；配合 `--json` 或 `--quiet` 输出结构化 JSON                                                  |
| `--list-functions`               | 列出内置 + 工程自定义函数对象；无 `-p` 时只列内置                                                           |
| `--describe-block <type>`        | 输出基础元件定义（端口、参数、字段等）                                                                      |
| `--audit-layout`                 | 检查节点重叠、间距与接口方向后退出                                                                          |
| `--quiet`                        | 只输出错误与最终文件信息；查询 / `--summary` 无 `--json` 时把 JSON 打印到标准输出                           |
| `--help, -h`                     | 显示帮助并退出                                                                                              |

参数覆盖路径（`--set`、`--sweep`、事件 action、`scenario.overrides` 共用）：

- `blockId.param=值`：顶层块 / 组件实例参数；
- `blockId.inputValues.port=值`：未连接输入的设定值（有限数值）；
- `instance:<instanceId>.<param>=值`：已有函数实例 `initArgs`；
- `function:<moduleId>#<instanceId>.<param>=值`：函数实例 `initArgs`，不存在时自动创建；
- `component:<componentId>.<blockId>.<param>=值`：组件定义内部块参数（运行时事件会映射到所有已实例化的运行时块）。

事件触发类型：

- `at: { tick }` / `at: { seconds }`：指定 tick / 时刻执行前生效；
- `when: { signal, op, level, forTicks? }`：信号条件连续满足 `forTicks` 个 tick 后触发，动作下一 tick 生效；`once` 默认 `true`；
- `after: { event, delayTicks? | delaySeconds? }`：被引用事件生效后再延迟触发。

行为约定：

- 命令行固定以 `max` 模式运行，不受实时节拍限制；`--evaluate` 恒为 `max` 模式。
- 未指定 `--signal` 时优先使用示波器通道源；工程没有示波器时默认导出顶层基础块输出。
- 信号标识就是运行时 id `blockId.port`：顶层块 `blockId` 为英文语义元素 id（如 `plant.y`），组件内部块带实例前缀（`inst::inner.port`），可用 `--list-signals` 查看；没有独立的信号别名层。
- `--ticks N` 在不设置 `--sample-every` 时 CSV 有 N 行数据（表头另计）；设置 `--sample-every k` 时每 k 个 tick 采样一次，行数约为 `ceil(N/k)`，每个采样点对应执行后的 tick。
- 事件只允许参数类路径，不允许改变拓扑 / 连线 / 类型 / `constexpr`；动作不重置 tick。
- 运行时出现 NaN / Inf 或块异常会立即停止，并打印元件、端口、tick、输入与参数。
- `--audit-layout` 返回 0 表示布局通过；返回 1 表示存在重叠、间距过小或接口方向问题。
- `--evaluate` 失败分类与返回码、全部指标类型、表达式、跨工况、窗口与事件语义、`--summary` / `--trace` JSON 字段与 AI 调参流程见 [`tuning.md`](tuning.md)。
