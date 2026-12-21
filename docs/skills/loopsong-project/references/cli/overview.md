# 命令行总览

> 对应规范第 8.9 节：`npm run sim` 校验、试跑、事件调度、导出与结构化查询。命令按模块与子命令组织；设计目标 / 指标 / 表达式 / 跨工况见 [`testbench/overview.md`](../testbench/overview.md)，事件见 [`events.md`](../events.md)，AI 调参流程见 [`../tuning.md`](../tuning.md)。

## 1. 命令结构

```bash
npm run sim -- <模块> <子命令> [选项]
npm run sim -- <模块> --help              # 模块帮助
npm run sim -- <模块> <子命令> --help      # 子命令帮助
npm run sim -- help [模块 [子命令]]        # 同上
```

| 模块    | 子命令       | 作用                                                | 文档                   |
| ------- | ------------ | --------------------------------------------------- | ---------------------- |
| `sim`   | `run`        | 运行工程并导出信号（CSV / JSON）                    | [`sim.md`](sim.md)     |
|         | `summary`    | 运行工程并输出测量摘要                              | [`sim.md`](sim.md)     |
|         | `trace`      | 运行工程并导出结构化诊断 trace                      | [`sim.md`](sim.md)     |
| `eval`  | `evaluate`   | 按 testbench 评估指标                               | [`eval.md`](eval.md)   |
|         | `sweep`      | 参数扫描（有 testbench 时按评估结果排序）           | [`eval.md`](eval.md)   |
| `check` | `validate`   | 校验工程格式 / 语义 / 编译与执行顺序判定（可加 `--audit-layout`） | [`check.md`](check.md) |
|         | `order`      | 检查顺序连线与严判 / 松判执行顺序确定性（`--policy`） | [`check.md`](check.md) |
|         | `pins`       | 检查未连接输入 / 未使用输出等空引脚                 | [`check.md`](check.md) |
|         | `layout`     | 仅做布局审计                                        | [`check.md`](check.md) |
|         | `autolayout` | 自动布局节点并写出工程（`--out` / `--write`）       | [`check.md`](check.md) |
| `query` | `signals`    | 列出运行时信号                                      | [`query.md`](query.md) |
|         | `functions`  | 列出内置 + 工程自定义函数对象                       | [`query.md`](query.md) |
|         | `function`   | 查看单个函数对象模块详情（含源码）                  | [`query.md`](query.md) |
|         | `block`      | 查看基础元件定义                                    | [`query.md`](query.md) |

快速示例：

```bash
# 运行 2 秒，导出 CSV 与 JSON
npm run sim -- sim run -p project.json -s 2 --signal gain.y --csv out.csv --json result.json

# 测量摘要 / trace
npm run sim -- sim summary -p project.json -s 0.1 --signal gain.y --json result.json --quiet
npm run sim -- sim trace -p project.json -n 40000 --trace trace.json --trace-from 0 --trace-to 200 --trace-every 10

# 评估 / 参数扫描
npm run sim -- eval evaluate -p project.json --json eval.json --quiet
npm run sim -- eval sweep -p project.json --sweep pi.kp=1..5:0.5 --sweep pi.ki=20,40,80 --json sweep.json

# 校验 / 布局 / 查询
npm run sim -- check validate -p project.json --audit-layout --json validate.json --quiet
npm run sim -- check order -p project.json --policy strict --json order.json --quiet
npm run sim -- check pins -p project.json --json pins.json --quiet
npm run sim -- check layout -p project.json --quiet
npm run sim -- check autolayout -p project.json --write --quiet
npm run sim -- query signals -p project.json --json signals.json --quiet
npm run sim -- query functions --json functions.json --quiet
npm run sim -- query function builtin.module.pid --quiet
npm run sim -- query block gain --json gain.json --quiet
```

## 2. 通用选项

| 选项                   | 说明                                                                              |
| ---------------------- | --------------------------------------------------------------------------------- |
| `--project, -p <文件>` | 工程 JSON 路径；`query functions` / `query function` 可省略，`query block` 不需要 |
| `--set <path=值>`      | 覆盖参数，可重复；值按 JSON 解析，路径见 [`overrides.md`](overrides.md)           |
| `--json <文件>`        | 导出结果 JSON（运行时结果 / 评估 / 扫描 / 校验 / 查询）                           |
| `--quiet`              | 只输出错误与最终文件信息；查询 / 摘要无 `--json` 时把 JSON 打印到标准输出         |
| `--policy <模式>`      | 仅 `check order`：`auto`（默认，跟随工程 `orderPolicy`）/ `loose` / `strict` 覆盖判定模式；`--strict` 为 `--policy strict` 简写，也可用于 `check pins` |
| `--help, -h`           | 查看帮助；可放在模块或子命令后查看对应帮助                                        |

行为约定：

- 命令行固定以 `max` 模式运行，不受实时节拍限制；`eval evaluate` 恒为 `max` 模式。
- 未指定 `--signal` 时优先使用示波器通道源；工程没有示波器时默认导出顶层基础块输出。
- 信号名是运行时块 id；组件内部块带实例前缀（`inst::inner.port`），可用 `query signals` 查看；工程 `signals` 别名可替代运行时 id 使用（CLI / testbench / 表达式 / trace 均支持）。
- 运行时出现 NaN / Inf 或块异常会立即停止，并打印元件、端口、tick、输入与参数。
- 同时兼容平铺参数写法（如 `npm run sim -- -p project.json --evaluate`）；脚本与生成工具推荐使用上面的分模块子命令。

## 3. 返回码

| 返回码 | 含义                                                                                                                                               |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`    | 成功 / 评估通过 / 校验通过 / 顺序检查通过 / 空引脚检查通过（无错误或仅提醒且未启用 `--strict`）/ 布局通过 / 扫描至少一个候选成功                                  |
| `1`    | 指标未达标、`--fail-on-regression` 触发、编译或运行错误、校验失败、顺序检查失败（结构错误或严判歧义）、空引脚检查失败（必需输入缺失或 `--strict`）、布局失败、扫描无候选成功、查询失败 |
| `2`    | 用法或配置错误（参数解析、覆盖路径、工程格式、testbench / 事件文件、事件配置）                                                                     |
| `3`    | `eval evaluate` 运行错误（`failureKind: "runtime"`）                                                                                               |
