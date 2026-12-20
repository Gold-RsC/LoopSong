# eval：评估与参数扫描

> `eval` 模块按 `testbench` 评估指标或批量扫描参数。testbench 字段与指标定义见 [`../testbench/overview.md`](../testbench/overview.md)，覆盖路径见 [`overrides.md`](overrides.md)，事件见 [`../events.md`](../events.md)。

## 1. `eval evaluate`

```bash
npm run sim -- eval evaluate -p project.json --json eval.json --quiet
npm run sim -- eval evaluate -p project.json --testbench goals.json --quiet
npm run sim -- eval evaluate -p project.json --events events.json --at-tick 40:load.current=5 --quiet
```

| 选项                            | 说明                                                                     |
| ------------------------------- | ------------------------------------------------------------------------ |
| `--project, -p <文件>`          | 工程 JSON 路径（必填）                                                   |
| `--testbench <文件>`            | 外部 testbench JSON（结构同工程 `testbench` 字段）                       |
| `--ticks, -n <整数>`            | 覆盖运行 tick 数                                                         |
| `--seconds, -s <秒>`            | 覆盖运行秒数                                                             |
| `--events <文件>`               | 事件文件，与 testbench / scenario 事件合并                               |
| `--at-tick <tick>:<path>=<值>`  | 内联 tick 事件，可重复                                                   |
| `--at-seconds <秒>:<path>=<值>` | 内联秒事件，可重复                                                       |
| `--set <path=值>`               | 覆盖参数，可重复                                                         |
| `--json <文件>`                 | 写出评估结果 JSON（含 `warnings` / 可选 `baseline` 字段）                |
| `--baseline <文件>`             | 与之前 `eval evaluate` 输出的 JSON 对比，生成 `baseline` 对比结果        |
| `--baseline-tolerance <数值>`   | 数值变化超过容差时记录到 `baseline.changed`（需配合 `--baseline`）       |
| `--fail-on-regression`          | 当前评估通过但 `baseline.ok === false` 时返回 `1`（需配合 `--baseline`） |
| `--report <文件.md>`            | 写出 Markdown 评估报告（目前只支持 `.md`）                               |
| `--quiet`                       | 只输出错误与最终文件信息；无 `--json` 时把 JSON 打印到标准输出           |

输出 JSON：

```json
{
  "project": "...",
  "projectName": "...",
  "name": "测试台名称",
  "tickRate": 20000,
  "passed": false,
  "failureKind": "metric",
  "score": 75,
  "violationExcess": 0.5,
  "scenarios": [
    {
      "id": "default",
      "passed": false,
      "score": 75,
      "metrics": [
        { "id": "final", "type": "final", "value": 6, "passed": true, "weight": 3, "score": 1 },
        {
          "id": "err",
          "type": "rmsError",
          "value": 1,
          "passed": false,
          "weight": 1,
          "max": 0.5,
          "excess": 0.5
        }
      ],
      "violations": [],
      "events": { "total": 0, "applied": 0, "occurrences": 0, "items": [] }
    }
  ],
  "crossMetrics": [],
  "violations": [
    {
      "scenarioId": "default",
      "metricId": "err",
      "limit": "max",
      "bound": 0.5,
      "value": 1,
      "excess": 0.5
    }
  ],
  "errors": [],
  "warnings": []
}
```

- `warnings`：非致命配置提示（如测量窗口 `fromSeconds / toSeconds` 或触发窗口超出运行时长被截断），条目为 `{ scenarioId?, metricId?, message }`；终端非 `--quiet` 模式下也会打印 `警告：...`；
- `baseline`（仅 `--baseline` 时出现）：

```json
{
  "baseline": {
    "ok": true,
    "compared": 2,
    "regressions": [],
    "missing": [],
    "added": [],
    "changed": [],
    "scoreDelta": 0
  }
}
```

- 指标键：工况指标为 `scenarioId:metricId`，跨工况指标为 `cross:metricId`；
- `regressions`：基线通过 → 当前未通过（`pass-to-fail`）或基线有值 → 当前 `null`（`value-lost`）；
- `missing` / `added`：基线中但当前缺失 / 当前新增的指标；
- `changed`：提供 `--baseline-tolerance` 时，两边数值差超过容差的指标；
- `ok = regressions 为空且 changed 为空`；默认只报告，`--fail-on-regression` 才会把“当前评估通过但 `baseline.ok === false`”改为返回码 `1`；
- `--report <文件.md>`：写出 Markdown 报告，包含概要、警告 / 错误、工况汇总与指标表、事件时间线、跨工况指标、违例明细；配置错误时也会写出仅含错误概要的报告；
- `--baseline` 文件读取或格式错误返回码 `2`。

失败分类与返回码：

| `failureKind` | 返回码 | 含义                                                                      |
| ------------- | ------ | ------------------------------------------------------------------------- |
| `none`        | `0`    | 全部指标通过                                                              |
| `metric`      | `1`    | 运行正常完成，但存在指标未达标 / 无法计算；或 `--fail-on-regression` 触发 |
| `config`      | `2`    | 用法、工程格式 / 校验 / 编译、testbench 配置 / 表达式配置错误             |
| `runtime`     | `3`    | 仿真运行错误（NaN / Inf、块异常等）                                       |

- 配置错误 / 运行错误 / 指标未达标都会尽量写出结果 JSON；配置错误优先于运行错误，运行错误优先于指标失败；
- 工况级 `errorKind: "config" | "runtime"`；`eval sweep` 候选失败包含 `errorKind`。

## 2. `eval sweep`

```bash
npm run sim -- eval sweep -p project.json --sweep pi.kp=1,2,4 --sweep pi.ki=10..100:30 --json sweep.json --quiet
npm run sim -- eval sweep -p project.json --sweep mode='["sine","square"]' --quiet
npm run sim -- eval sweep -p project.json --sweep pi.kp=1..5:0.5 --events events.json --json sweep.json --quiet
```

- 至少一个 `--sweep <path=...>`，可重复；
- 语法：`path=值1,值2`、`path=起..止:步长`（步长缺省 1）或 `path=[JSON 数组]`；同一路径不能重复扫描；候选数量上限 `5000`；
- 其余选项同 `eval evaluate`（`--project` / `--testbench` / `--ticks` / `--seconds` / `--events` / `--at-*` / `--set` / `--json` / `--quiet`）；
- `--sweep-top <n>`：排序后只把排名前 `n` 个候选写入 `candidates`，`sweep.total` 仍为完整候选数，并补充 `sweep.returned`；
- 每个候选独立克隆工程、应用覆盖、应用 CLI 事件（以及 testbench / scenario 事件），编译并运行；
- 有 testbench（工程内嵌或 `--testbench`）时按 `passed → score → violationExcess → 生成顺序` 排序输出 `evaluation`；无 testbench 时按生成顺序输出 `signals`、`summary` 与 `events`；
- 输出 JSON 顶层：`{ project, projectName, name, tickRate, sweep: { mode, axes, total, elapsedMs }, candidates: [...] }`；候选含 `rank / index / assignments / ok / error? / errorKind?`；
- 返回码：至少一个候选成功为 `0`，全部失败为 `1`；用法 / 路径错误为 `2`。
