# AI 调参流程与示例

> 本文件聚焦 AI 如何按目标指标迭代参数。命令行模块与子命令见 [`cli/overview.md`](cli/overview.md)，testbench 与指标见 [`testbench/overview.md`](testbench/overview.md)，统一事件见 [`events.md`](events.md)。

## 1. 文档导航

| 需要了解的内容                                 | 读取                                                         |
| ---------------------------------------------- | ------------------------------------------------------------ |
| 命令行模块、子命令、通用选项与返回码           | [`cli/overview.md`](cli/overview.md)                         |
| `sim run / sim summary / sim trace` 选项与输出 | [`cli/sim.md`](cli/sim.md)                                   |
| `eval evaluate / eval sweep` 选项与 JSON 输出  | [`cli/eval.md`](cli/eval.md)                                 |
| `check validate / check pins / check layout`   | [`cli/check.md`](cli/check.md)                               |
| `query signals / functions / block`            | [`cli/query.md`](cli/query.md)                               |
| `--set` / 事件 / scenario 覆盖路径             | [`cli/overrides.md`](cli/overrides.md)                       |
| testbench 字段、工况、窗口与得分规则           | [`testbench/overview.md`](testbench/overview.md)             |
| 指标类型与计算口径                             | [`testbench/metrics.md`](testbench/metrics.md)               |
| 表达式指标                                     | [`testbench/expressions.md`](testbench/expressions.md)       |
| 跨工况指标                                     | [`testbench/cross-scenario.md`](testbench/cross-scenario.md) |
| 事件 `at / when / after` 与 CLI 事件参数       | [`events.md`](events.md)                                     |

## 2. AI 调参流程建议

1. **读目标**：先确认 `testbench.metrics`、工况、事件与权重；若用户只给文字目标，先补全 `testbench` 并与用户确认指标口径（例如 THD 的基波频率、调整率的口径与参考工况）。
2. **先校验**：用 `npm run sim -- check validate -p <工程.json> --json validate.json --quiet`、`check pins -p <工程.json> --json pins.json --quiet` 或 `check layout -p <工程.json> --quiet` 排除格式、校验、空引脚与布局问题；再用 `eval evaluate -p <工程.json> --quiet` 获取基准得分与违例。
3. **小步实验**：用 `eval sweep -p <工程.json> --sweep <path=...>` 粗扫定位参数区间，再缩小范围细扫；用 `--at-tick / --events` 复现负载阶跃、输入跳变、短路、模式切换等动态工况。
4. **看违例与细节**：根据 `violations` 的 `metricId / limit / excess` 与指标 `details`（有效窗口、基波、谐波、功率分量）决定下一步；不要只看总分。需要确认没有引入退化时用 `eval evaluate --baseline <上次评估.json>` 对比，必要时加 `--baseline-tolerance` / `--fail-on-regression`。
5. **查原因**：波形或数值异常时用 `sim summary` 看统计、用 `sim trace --trace <文件> --trace-from/--trace-to/--trace-every --trace-signal` 看逐块执行、冻结 / 跳过原因、饱和 / 近零除事件与参数修改事件。
6. **保持安全**：只改用户允许的参数，优先通过 `overrides / --set / 事件` 修改；不要为了通过指标擅自改拓扑、触发关系或内置定义。调参完成后返回修改后的完整工程 JSON 或明确的参数改动清单与评估结果；需要给用户可读交付时用 `eval evaluate --report report.md` 生成 Markdown 报告。

## 3. 最小示例工程与预期输出

完整可运行示例见 [`../examples/`](../examples/README.md)：

- `control-flow-demo.json`：开启扁平模式（`flatMode: true`，展开显示可交互内部结构）、`signals` 别名与评估；
- `metrics-demo.json`：功率、功率因数、效率、表达式、相位差、THD、谐波含有率与 RMS 比例；
- `cross-scenario-demo.json`：多工况负载调整率（`scenarioDifference / scenarioRatio / scenarioErrorPercent`）；
- `events-demo.json`：定时事件、`tripTime` / `tripPeak` 与 `lastSeconds` 窗口。
