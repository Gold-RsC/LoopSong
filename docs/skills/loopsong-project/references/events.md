# 统一事件模型

> 事件用于在运行时按 tick、信号条件或前序事件修改参数 / 输入设定值 / 函数实例初始化参数。`testbench.events`、`scenario.events` 与 CLI `--events` / `--at-tick` / `--at-seconds` 共用同一套规则；路径语法见 [`cli/overrides.md`](cli/overrides.md)。

## 1. 事件格式

事件统一格式 `{ id?, comment?, at?, when?, after?, actions: [{ path, value }], once? }`，触发器三选一：

| 触发器                                           | 说明                                                                                                                                                                                                             |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `at: { tick }`                                   | 在指定 tick **执行前**应用 action；tick 从 0 开始，与 trace / 调试单步 tick 编号一致                                                                                                                             |
| `at: { seconds }`                                | 换算 `tick = Math.round(seconds * tickRate)`；`tick` 与 `seconds` 只能二选一                                                                                                                                     |
| `when: { signal, op, level, forTicks? }`         | 每个 tick 执行完成后检查输出；`op` 为 `>`、`>=`、`<`、`<=`、`==`、`!=`；条件连续满足 `forTicks`（默认 1）个 tick 后触发，动作从下一 tick 生效；`once` 默认 `true`，设为 `false` 时在条件重新由假变真后可再次触发 |
| `after: { event, delayTicks? \| delaySeconds? }` | 被引用事件生效后再延迟指定 tick 数 / 秒数触发本事件（延迟默认 0）；`event` 必须存在于合并后的事件表中                                                                                                            |

- 每个事件必须包含至少 1 个 action（最多 50 个）；`path` 使用与 `--set` 相同的路径语法；
- 同一 tick 的执行顺序：CLI 内联 `--at-tick` / `--at-seconds`（命令行顺序）→ `--events` 文件顺序 → `testbench.events` → `scenario.events`；
- 时间超过运行时长的 `at` 事件不会执行；`when` 在最后一个 tick 之后才满足时没有下一 tick 可应用；结果中的 `applied`（触发过的不同事件数）与 `total` 差值可看出未执行事件，`occurrences` 记录实际触发次数；
- 事件只允许修改运行时参数 / 输入设定值 / 函数实例 `initArgs` / 组件内部块参数，不允许改变拓扑、连线、元件类型或 `constexpr`；路径错误、条件信号无法解析、`after` 引用不存在等属于 `config` 错误；
- 动作通过 `Simulation` 增量更新 API 应用，不重置 tick 与历史状态；事件记录写入普通运行 / 评估 / 候选 JSON 的 `events` 字段与 trace 的 `parameterChange` 事件。

## 2. CLI 事件参数

```bash
# 普通单次运行也可注入事件（不自动执行 testbench 事件）
npm run sim -- sim summary -p project.json -n 40000 \
  --at-tick 0:val.u=0 \
  --at-tick 4000:load.current=5 \
  --at-seconds 1.2:fault.short=0 \
  --json result.json --quiet

# 复杂条件 / 事件链 / 多 action 使用事件文件
npm run sim -- eval evaluate -p project.json -s 1.5 --events events.json --json eval.json --quiet
```

- `--events <file.json>` 文件格式 `{ "events": [...] }`，与 `testbench.events` / `scenario.events` 使用同一 schema；
- `--at-tick <tick>:<path>=<value>`、`--at-seconds <秒>:<path>=<value>` 为单 action 内联语法，可重复；`<path>=<value>` 解析规则与 `--set` 相同（路径可以包含 `component:` / `function:` 等冒号）；
- 作用范围：普通单次运行（`sim run / sim summary / sim trace`）执行 CLI 内联与 `--events` 事件；`eval evaluate / eval sweep` 执行 CLI 事件并与 testbench / scenario 事件合并；`--events` / `--at-*` 不能与 `check validate / check layout`、`query signals` 等只读查询同用；
- 普通运行与评估结果均带 `events: { total, applied, occurrences, items, truncated? }`；`items` 记录 `id / source / triggerKind / triggerTick / effectiveTick / actions / triggeredBy? / condition?`；trace 的 `events` 增加 `kind: "parameterChange"` 记录。
