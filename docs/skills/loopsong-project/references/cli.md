# 命令行仿真

> 对应规范第 8.9 节：`npm run sim` 校验、试跑与数据导出。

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
