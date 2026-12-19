# 命令行仿真

> 对应规范第 8.9 节：`npm run sim` 校验、试跑与数据导出。

### 8.9 命令行仿真

不启动浏览器也可以运行工程、做批量参数实验并导出数据：

```bash
# 运行 2 秒，导出 CSV
npm run sim -- --project path/to/project.json --seconds 2 --csv out.csv

# 运行固定 tick 数，选择信号
npm run sim -- -p project.json -n 40000 --signal gain.y --csv run.csv

# 参数覆盖，导出最终值 JSON
npm run sim -- -p project.json -n 20000 --set pi.kp=2 --set pi.ki=80 --json result.json

# 信号测量摘要 / 运行诊断 trace / 按 testbench 评估 / 参数扫描（详见 tuning.md）
npm run sim -- -p project.json -s 2 --signal gain.y --summary --json result.json
npm run sim -- -p project.json --evaluate --json eval.json
npm run sim -- -p project.json --sweep pi.kp=1..5:0.5 --sweep pi.ki=20,40,80 --json sweep.json

# 查看所有可导出的运行时信号
npm run sim -- -p project.json --list-signals

# 布局检查
npm run sim -- -p project.json --audit-layout
```

| 参数                      | 说明                                                                                                |
| ------------------------- | --------------------------------------------------------------------------------------------------- |
| `--project, -p <文件>`    | 工程 JSON 路径（必需）                                                                              |
| `--ticks, -n <整数>`      | 运行指定 tick 数（与 `--seconds` 二选一；都不写时默认 1 秒）                                        |
| `--seconds, -s <秒>`      | 运行指定秒数，按工程 `tickRate` 换算（与 `--ticks` 二选一）                                         |
| `--csv <文件>`            | 导出 `tick,time,信号...` CSV                                                                        |
| `--json <文件>`           | 导出结果 JSON（最终值；`--summary` 附带测量摘要，`--evaluate` / `--sweep` 附带评估结果）            |
| `--signal <blockId.port>` | 指定信号，可重复；组件内部块用运行时 id（如 `inst::gain.y`）；不能与 `--scope` 同时使用             |
| `--scope <scopeId>`       | 用指定示波器的通道作为默认信号；不能与 `--signal` 同时使用                                          |
| `--sample-every <整数>`   | CSV 采样间隔 tick，默认 1                                                                           |
| `--summary, --measure`    | 计算所选信号测量摘要（min/max/mean/rms/频率/首末值）并写入 `--json`                                 |
| `--trace <文件>`          | 导出结构化运行诊断：执行顺序、冻结 / 饱和 / 近零除事件与 `--trace-tick` 快照                        |
| `--trace-tick <tick>`     | 与 `--trace` 配合，可重复；记录指定 tick 的逐块输入 / 输出                                          |
| `--evaluate`              | 按工程 `testbench` 或 `--testbench` 文件评估指标；返回 0 全部通过 / 1 未通过                        |
| `--testbench <文件>`      | 外部 testbench JSON（结构同工程 `testbench` 字段）                                                  |
| `--sweep <path=...>`      | 参数扫描，可重复；有 testbench 时按评估排序，否则输出测量摘要                                       |
| `--set <path=值>`         | 覆盖参数，可重复，值按 JSON 解析；路径格式见下方                                                    |
| `--list-signals`          | 列出所有可导出的运行时块输出后退出                                                                  |
| `--audit-layout`          | 检查节点重叠、间距与接口方向后退出                                                                  |
| `--quiet`                 | 只输出错误与最终文件信息；`--summary` / `--evaluate` / `--sweep` 无 `--json` 时把 JSON 打到标准输出 |
| `--help, -h`              | 显示帮助并退出                                                                                      |

参数覆盖路径（`--set` 与 `--sweep` 共用）：

- `blockId.param=值`：顶层块 / 组件实例参数；
- `blockId.inputValues.port=值`：未连接输入的设定值（有限数值）；
- `instance:<instanceId>.<param>=值`：已有函数实例 `initArgs`；
- `function:<moduleId>#<instanceId>.<param>=值`：函数实例 `initArgs`，不存在时自动创建；
- `component:<componentId>.<blockId>.<param>=值`：组件定义内部块参数。

行为约定：

- 命令行固定以 `max` 模式运行，不受实时节拍限制。
- 未指定 `--signal` 时优先使用示波器通道源；工程没有示波器时默认导出顶层基础块输出。
- 信号名是运行时块 id；组件内部块带实例前缀（`inst::inner.port`），先用 `--list-signals` 查看最稳妥。组件实例的对外输出不会以实例 id 出现在运行时信号列表里，推荐把示波器接到组件输出让默认导出自动解析，或使用内部输出别名（如 `inst::out.y`）。
- `--ticks N` 在不设置 `--sample-every` 时 CSV 有 N 行数据（表头另计）；设置 `--sample-every k` 时每 k 个 tick 采样一次，行数约为 `ceil(N/k)`，每个采样点对应执行后的 tick。
- 运行时出现 NaN / Inf 或块异常会立即停止，并打印元件、端口、tick、输入与参数。
- `--audit-layout` 返回 0 表示布局通过；返回 1 表示存在重叠、间距过小或接口方向问题。
- `testbench` 配置、全部指标类型、`--evaluate` / `--sweep` 的 JSON 结构、`--summary` / `--trace` 字段与 AI 调参流程见 [`tuning.md`](tuning.md)。

---
