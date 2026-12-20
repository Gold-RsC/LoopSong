# 表达式指标 `expression`

> `type: "expression"` 用安全的表达式语言对多个观测信号做聚合与运算，不使用 `eval` / `new Function`。通用指标字段见 [`metrics.md`](metrics.md)。

```json
{
  "id": "efficiency",
  "type": "expression",
  "expr": "mean(vout*iout) / mean(vin*iin)",
  "vars": { "vin": "src.v", "iin": "src.i", "vout": "plant.v_out", "iout": "plant.i_out" },
  "min": 0.85,
  "max": 1.0
}
```

- 变量解析优先级：`vars` > 工程顶层 `signals` 别名；未在 `vars` 中声明的别名只要在表达式中出现就会自动解析；标识符规则 `[A-Za-z_][A-Za-z0-9_]*`；
- 不使用 `eval` / `new Function` 执行用户表达式；支持语法：数字、变量（时间序列）、`+ - * / ^`、括号、一元正负；
- 聚合函数（序列 → 标量）：`mean`、`rms`、`acRms`、`min`、`max`、`first`、`final`、`peakToPeak`、`absoluteMax`；
- 标量 / 逐点函数：`abs`、`sqrt`、`ln`、`exp`、`pow`、`clamp(x, lo, hi)`、`min(a,b)`、`max(a,b)`（`min` / `max` 单参数且为序列时为聚合，双参数时为标量或逐点取小 / 取大）；常量 `pi`；
- 序列运算按相同 tick 网格对齐，标量自动广播；最终结果必须为标量；
- 表达式解析失败、未知变量 / 函数、参数数量错误、结果仍为序列属于 **config 错误**（带指标 id 与原因）；除零或 NaN / Infinity 结果为 `value: null` 并给出 `note`；
- 限制：表达式长度 ≤ 2000 字符、token ≤ 300、嵌套深度 ≤ 32。
