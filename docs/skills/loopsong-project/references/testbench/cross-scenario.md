# 跨工况指标

> 跨工况指标比较同一 testbench 中两个工况的取值，用于负载调整率、均流比例、模式切换前后差值等。场景定义与窗口见 [`overview.md`](overview.md)，通用指标字段见 [`metrics.md`](metrics.md)。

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
