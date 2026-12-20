# 指标定义

> `testbench.metrics` 的字段、基础 / 波形 / 功率 / 谐波 / 相位与保护 / 恢复指标口径。窗口见 [`overview.md`](overview.md)，表达式见 [`expressions.md`](expressions.md)，跨工况见 [`cross-scenario.md`](cross-scenario.md)。

## 1. 通用字段

| 字段                              | 说明                                                                                                                                                 |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                              | 可选，结果中的指标名；省略时自动生成                                                                                                                 |
| `type`                            | 指标类型，见下方基础 / 波形 / 保护表、表达式与跨工况文档                                                                                             |
| `signal`                          | 观测信号：运行时 id `blockId.port`（组件内部块如 `inst::gain.y`）或工程 `signals` 别名；`expression` 与跨工况指标可省略 / 用 `signalA` / `signalB`   |
| `reference`                       | 参考目标：误差 / 阶跃 / 相位 / `rmsRatio` / `recoveryTime` 的数值或参考信号（`phaseDifferenceDeg` 与 `rmsRatio` 必须是参考信号）                     |
| `expr` / `vars`                   | `expression` 必填安全表达式与可选局部变量映射（变量 -> 信号 id / 别名）                                                                              |
| `voltage` / `current`             | `power` / `powerFactor` 必填电压、电流信号                                                                                                           |
| `input` / `output`                | `efficiency` 必填 `{ voltage, current }` 输入与输出信号                                                                                              |
| `fundamentalHz`                   | `thd` / `harmonicContent` / `harmonicFrequency` 必填；`phaseDifferenceDeg` 可选（缺省自动检测）                                                      |
| `order` / `minOrder` / `maxOrder` | `harmonicContent` 的 `order` 必填（>=2）；`thd` 的 `maxOrder` 默认 20；`harmonicFrequency` 默认分析 2..20 次                                         |
| `alignToCycles`                   | 谐波 / 相位指标是否整周期对齐，默认 `true`                                                                                                           |
| `tolerance` / `tolerancePercent`  | `settlingTime` / `recoveryTime` 的误差带（绝对或相对阶跃幅度 %，默认 2%）                                                                            |
| `initial`                         | 可选，阶跃类指标初始值；缺省取窗口内首个采样值                                                                                                       |
| `tripSignal` / `edge` / `level`   | `tripPeak` 的保护 / 触发信号；`tripTime` / `tripPeak` / `recoveryTime.trigger` 的边沿（默认 `rising`）与阈值（默认 0.5）                             |
| `trigger`                         | `recoveryTime` 可选 `{ signal, edge?, level? }`，缺省从窗口起点开始恢复计时                                                                          |
| `aggregate` / `relativeTo`        | 跨工况指标：`aggregate` 取 `final`（默认）、`mean`、`rms`、`min`、`max`、`peakToPeak`、`absoluteMax`、`first`；`relativeTo` 为 `A` / `B`（默认 `B`） |
| `window`                          | 可选时间窗口（见 [`overview.md`](overview.md)）；缺省取整段运行                                                                                      |
| `min` / `max` / `weight` / `unit` | 合格下限 / 上限（含边界，都缺省时仅要求结果有限）、权重（默认 1；`0` 表示硬约束，不计入得分分母但仍决定 `passed`）、展示单位                         |

> `weight: 0` 适用于安全约束 / 保护阈值类指标：它不参与 `score` 的分母计算，但任何一条未通过都会让 `passed: false` 并生成违例。

## 2. 基础与波形指标

| type                 | 计算口径                                                                                                                        | 默认单位 |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `first` / `final`    | 窗口内首个 / 最后一个有限采样值                                                                                                 | —        |
| `min` / `max`        | 窗口内最小 / 最大值                                                                                                             | —        |
| `peakToPeak`         | `max - min`                                                                                                                     | —        |
| `absoluteMax`        | `max(abs(min), abs(max))`                                                                                                       | —        |
| `mean` / `rms`       | 窗口内均值 / 有效值                                                                                                             | —        |
| `acRms`              | `sqrt(max(0, rms² - mean²))`，去直流后的有效值                                                                                  | —        |
| `frequencyHz`        | 复用 `measureChannel`：中点阈值 + 5% 峰峰值迟滞 + 线性插值；不足两次穿越 / 近似直流返回 `null`；`details` 给出方法与 period     | `Hz`     |
| `period`             | `1 / frequencyHz`                                                                                                               | `s`      |
| `thd`                | Hann 窗谐波分析；总谐波失真 = 除基波外各次谐波幅值平方和开根 / 基波幅值；`details` 给出基波、`harmonics`（主要 5 项）与有效窗口 | `%`      |
| `harmonicContent`    | 指定 `order` 次谐波相对基波的百分比（`order` 必填，>=2）                                                                        | `%`      |
| `harmonicFrequency`  | `minOrder..maxOrder` 范围内幅值最大的非基波谐波的频率（Hz）；`details` 附阶次与含有率                                           | `Hz`     |
| `rmsRatio`           | `rms(signal) / rms(reference)`（`reference` 必须为参考信号）；分母为 0 返回 `null`                                              | —        |
| `phaseDifferenceDeg` | 同一 Hann 窗单频点 DFT 的 `angle(signal) - angle(reference)`，归一化到 `[-180, 180]`；正值表示 `signal` 超前                    | `°`      |
| `power`              | `mean(voltage * current)` 窗口平均有功功率；`voltage` / `current` 为独立信号字段                                                | `W`      |
| `powerFactor`        | `mean(v * i) / (rms(v) * rms(i))`，保留功率符号；分母为 0 返回 `null`；`details` 附有功 / 视在功率                              | —        |
| `efficiency`         | `Pout / Pin`，`Pin = mean(input.voltage * input.current)`，`Pout` 同理；输入功率为 0 返回 `null`                                | —        |
| `rmsError`           | `sqrt(mean((signal - reference)^2))`                                                                                            | —        |
| `maxAbsError`        | `max(abs(signal - reference))`                                                                                                  | —        |
| `meanError`          | `mean(signal - reference)`，有符号                                                                                              | —        |
| `steadyStateError`   | `abs(mean(signal - reference))`；稳态误差配合 `window` 取末段窗口                                                               | —        |
| `overshoot`          | 阶跃超调百分比：`max(0, 峰值超过 reference 的部分) / abs(reference - initial) * 100`；参考信号取窗口末值                        | `%`      |
| `riseTime`           | 从阶跃 10% 到 90% 的上升时间，秒                                                                                                | `s`      |
| `settlingTime`       | 信号最后一次离开 `reference ± 误差带` 之后进入稳态带的首个采样时刻（相对仿真起点，秒）                                          | `s`      |

## 3. 保护 / 恢复指标

| type           | 计算口径                                                                                                                                                                                                   | 默认单位 |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `tripTime`     | 触发 / 保护信号首次满足边沿穿越 `level` 的时刻（秒，窗口内线性插值）；首个采样已处于触发态时返回首采样时刻；未触发返回 `null` 并说明                                                                       | `s`      |
| `tripPeak`     | 从窗口起点到首次触发采样（包含触发采样）之间 `signal` 的最大绝对值（`absolute: false` 时为带符号最大值）；需要 `tripSignal`；未触发返回 `null`                                                             | —        |
| `recoveryTime` | 从触发时刻（`trigger` 信号首次穿越，缺省为窗口起点）到 `signal` 进入 `reference ± 误差带` 并保持到窗口结束的时间（秒）；`tolerance` / `tolerancePercent` 默认相对阶跃 2%；未触发或未恢复返回 `null` 并说明 | `s`      |
