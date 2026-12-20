# eval：评估与参数扫描

> `eval` 模块按 `testbench` 评估指标或批量扫描参数。testbench 字段与指标定义见 [`../testbench/overview.md`](../testbench/overview.md)，覆盖路径见 [`overrides.md`](overrides.md)，事件见 [`../events.md`](../events.md)。

## 1. `eval evaluate`

```bash
npm run sim -- eval evaluate -p project.json --json eval.json --quiet
npm run sim -- eval evaluate -p project.json --testbench goals.json --quiet
npm run sim -- eval evaluate -p project.json --events events.json --at-tick 40:load.current=5 --quiet
```

| 选项                            | 说明                                                           |
| ------------------------------- | -------------------------------------------------------------- |
| `--project, -p <文件>`          | 工程 JSON 路径（必填）                                         |
| `--testbench <文件>`            | 外部 testbench JSON（结构同工程 `testbench` 字段）             |
| `--ticks, -n <整数>`            | 覆盖运行 tick 数                                               |
| `--seconds, -s <秒>`            | 覆盖运行秒数                                                   |
| `--events <文件>`               | 事件文件，与 testbench / scenario 事件合并                     |
| `--at-tick <tick>:<path>=<值>`  | 内联 tick 事件，可重复                                         |
| `--at-seconds <秒>:<path>=<值>` | 内联秒事件，可重复                                             |
| `--set <path=值>`               | 覆盖参数，可重复                                               |
| `--json <文件>`                 | 写出评估结果 JSON                                              |
| `--quiet`                       | 只输出错误与最终文件信息；无 `--json` 时把 JSON 打印到标准输出 |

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
  "errors": []
}
```

失败分类与返回码：

| `failureKind` | 返回码 | 含义                                                          |
| ------------- | ------ | ------------------------------------------------------------- |
| `none`        | `0`    | 全部指标通过                                                  |
| `metric`      | `1`    | 运行正常完成，但存在指标未达标 / 无法计算                     |
| `config`      | `2`    | 用法、工程格式 / 校验 / 编译、testbench 配置 / 表达式配置错误 |
| `runtime`     | `3`    | 仿真运行错误（NaN / Inf、块异常等）                           |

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
- 每个候选独立克隆工程、应用覆盖、应用 CLI 事件（以及 testbench / scenario 事件），编译并运行；
- 有 testbench（工程内嵌或 `--testbench`）时按 `passed → score → violationExcess → 生成顺序` 排序输出 `evaluation`；无 testbench 时按生成顺序输出 `signals`、`summary` 与 `events`；
- 输出 JSON 顶层：`{ project, projectName, name, tickRate, sweep: { mode, axes, total, elapsedMs }, candidates: [...] }`；候选含 `rank / index / assignments / ok / error? / errorKind?`；
- 返回码：至少一个候选成功为 `0`，全部失败为 `1`；用法 / 路径错误为 `2`。
