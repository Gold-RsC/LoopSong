# Skill 示例工程与预期输出

本目录提供可直接导入 LoopSong、也可直接用于命令行评估的完整 `version: 1` 工程示例。所有示例都通过布局审计与自身 testbench 验收。

## 示例列表

| 文件                                                   | 展示重点                                                                                                                    | 预期评估结果                                                                                                         |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| [`control-flow-demo.json`](control-flow-demo.json)     | `presentation.mode: "control-flow"`、`presentation: "group"` 分组组件（展开内部图）、`signals` 别名；显式控制链路与反馈回边 | `passed: true`，`score: 100`；`Uo` 终值约 `0.2857`，调节时间约 `0.004 s`                                             |
| [`metrics-demo.json`](metrics-demo.json)               | `power` / `powerFactor` / `efficiency` / `expression` / `phaseDifferenceDeg` / `thd` / `harmonicContent` / `rmsRatio`       | `passed: true`，`score: 100`；输入有功约 `10 W`、PF ≈ `1`、效率 ≈ `0.9`、相位差 ≈ `0°`、THD ≈ `0%`、RMS 比 ≈ `1.111` |
| [`cross-scenario-demo.json`](cross-scenario-demo.json) | 多工况 `no_load` / `full_load` 与 `scenarioDifference` / `scenarioRatio` / `scenarioErrorPercent`                           | `passed: true`，`score: 100`；差值 ≈ `-0.8`、比值 ≈ `0.9`、调整率 ≈ `10%`                                            |
| [`events-demo.json`](events-demo.json)                 | `testbench.events` 定时事件、`tripTime` / `tripPeak`、`window.lastSeconds`                                                  | `passed: true`，`score: 100`；触发时间约 `0.002125 s`、触发峰值 `10`、末段 RMS ≈ `4`                                 |

## 常用命令

以下命令在 LoopSong 仓库根目录执行（若 Skill 被复制到其他项目且没有 `npm run sim`，可直接把 JSON 导入 LoopSong 运行）：

```bash
# 评估控制展示示例
npm run sim -- eval evaluate -p docs/skills/loopsong-project/examples/control-flow-demo.json --quiet

# 评估功率 / 效率 / 谐波 / 相位示例
npm run sim -- eval evaluate -p docs/skills/loopsong-project/examples/metrics-demo.json --quiet

# 评估跨工况调整率示例（结果含 crossMetrics）
npm run sim -- eval evaluate -p docs/skills/loopsong-project/examples/cross-scenario-demo.json --quiet

# 评估事件与保护指标示例
npm run sim -- eval evaluate -p docs/skills/loopsong-project/examples/events-demo.json --quiet

# 使用外部事件文件 / 内联 tick 事件覆盖运行（普通单次运行同样生效）
npm run sim -- sim summary -p docs/skills/loopsong-project/examples/events-demo.json -n 10 \
  --at-tick 2:src.value=5 --at-tick 5:src.value=2 --json result.json --quiet

# 参数扫描：有 testbench 时自动按评估结果排序
npm run sim -- eval sweep -p docs/skills/loopsong-project/examples/control-flow-demo.json \
  --sweep ctrl.k=0.2,0.4 --json sweep.json --quiet

# 校验与结构化查询
npm run sim -- check validate -p docs/skills/loopsong-project/examples/control-flow-demo.json \
  --audit-layout --json validate.json --quiet
npm run sim -- query signals -p docs/skills/loopsong-project/examples/control-flow-demo.json \
  --json signals.json --quiet

# 运行 trace：区间采样 + 信号过滤 + 参数变化事件
npm run sim -- sim trace -p docs/skills/loopsong-project/examples/events-demo.json -n 10 \
  --at-tick 2:src.value=5 --trace trace.json --trace-from 0 --trace-to 6 --trace-every 2 \
  --trace-signal Iout --json result.json --quiet
```

说明：`eval evaluate` 的返回码为 `0` 全部通过 / `1` 指标未达标（`failureKind: "metric"`）/ `2` 配置或校验错误（`config`）/ `3` 运行错误（`runtime`）；命令总览与各模块选项见 [`../references/cli/overview.md`](../references/cli/overview.md)，评估 / 扫描完整 JSON 字段见 [`../references/cli/eval.md`](../references/cli/eval.md)。
