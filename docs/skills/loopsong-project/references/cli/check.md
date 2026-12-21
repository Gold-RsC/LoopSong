# check：校验与布局

> `check` 模块只做工程检查，不运行仿真。格式 / 语义规则见 [`../validation.md`](../validation.md)。

## 1. `check validate`

```bash
npm run sim -- check validate -p project.json --json validate.json --quiet
npm run sim -- check validate -p project.json --audit-layout --json validate.json --quiet
```

| 选项                   | 说明                                                           |
| ---------------------- | -------------------------------------------------------------- |
| `--project, -p <文件>` | 工程 JSON 路径（必填）                                         |
| `--set <path=值>`      | 覆盖参数，可重复                                               |
| `--audit-layout`       | 同时执行布局审计并把问题写入 `layout` 字段                     |
| `--json <文件>`        | 写出校验结果 JSON                                              |
| `--quiet`              | 只输出错误与最终文件信息；无 `--json` 时把 JSON 打印到标准输出 |

输出与行为：

- `{ project, name, ok, formatErrors, issues, compile: { ok, simulation, issues }, layout?, order: { policy, ok, issues }, signals, testbench }`；
- 会执行 `decodeProject` → `hydrateBuiltinProject` → `applyOverrides` → `compileProject`；指定 `--audit-layout` 时同时附加布局问题；
- 同时按工程 `orderPolicy`（缺省 `loose`）执行执行顺序检查：松判报告顺序连线结构错误 / 冗余提醒；严判存在并列可执行节点时产生 `order-ambiguous` error 并计入 `issues` / `compile.issues`，阻止编译（`compile.simulation` 为 `false`）且返回码为 `1`；
- 返回码：`0` 无错误（含严判通过），`1` 有错误（含严判歧义）。

## 2. `check order`

```bash
npm run sim -- check order -p project.json --json order.json --quiet
npm run sim -- check order -p project.json --policy strict --json order.json --quiet
npm run sim -- check order -p project.json --strict --quiet
```

| 选项                       | 说明                                                                                     |
| -------------------------- | ---------------------------------------------------------------------------------------- |
| `--project, -p <文件>`     | 工程 JSON 路径（必填）                                                                   |
| `--policy <auto\|loose\|strict>` / `--order-policy <...>` | 判定模式覆盖：`auto`（默认）跟随工程 `orderPolicy`（缺省 `loose`）；`loose` / `strict` 临时覆盖，不修改工程文件 |
| `--strict`                 | 等同 `--policy strict`（`check order` 下与 `--policy loose` 不能同时使用）                |
| `--set <path=值>`          | 覆盖参数，可重复（与其它 check 命令一致，用于判断 constexpr / 属性状态）                  |
| `--json <文件>`            | 输出结构化结果 JSON                                                                      |
| `--quiet`                  | 无 `--json` 时把 JSON 打印到标准输出；有 `--json` 时保持安静只给返回码                    |

检查内容（工程顶层图 + 每个非内置组件定义图分别检查）：

1. 顺序连线结构校验：`id` 重复、端点缺失（端点必须位于同一张图，所有图内节点——含组件实例、`scope`、`probe`、组件接口 / 参数块——均可作为端点；组件实例作为复合端点展开为内部全部块整体排序）、自环、重复 `from → to`、含顺序边的环；`constexpr` 端点按阶段检查：`constexpr ↔ constexpr` 允许并参与常量阶段排序；`constexpr → 调度节点` 给冗余提醒不阻断；`调度节点 → 已折叠 constexpr` 报错；
2. 冗余提醒（warning）：已有数据 / 触发 / 其他顺序依赖推出 `from → to` 时提示可删除，不阻断；
3. 按最终判定模式：`loose` 只报结构错误与冗余提醒；`strict` 额外对 constexpr 阶段与逐拍调度阶段分别做 Kahn 唯一性检查（图内全部节点含组件实例、观测 / 接口块均参与；组件实例在父图中作为复合节点），存在 >1 零入度候选节点报 `order-ambiguous` error。

输出 JSON 结构：

```json
{
  "project": "工程路径",
  "name": "工程名",
  "policy": "strict",
  "policySource": "cli",
  "ok": false,
  "graphs": [
    {
      "scope": "project",
      "componentId": null,
      "name": "工程名",
      "unique": false,
      "phases": [
        {
          "phase": "scheduled",
          "nodes": ["block_a", "block_b"],
          "unique": false,
          "order": ["block_a", "block_b"],
          "ambiguities": [
            {
              "ready": ["block_a", "block_b"],
              "message": "存在并列可执行节点：block_a、block_b"
            }
          ]
        }
      ]
    }
  ],
  "orderEdges": [{ "id": "ord_1", "from": "block_a", "to": "block_b" }],
  "issues": [
    {
      "severity": "error",
      "code": "order-ambiguous",
      "scope": "project",
      "blockIds": ["block_a", "block_b"],
      "message": "严判失败：...存在并列可执行节点..."
    }
  ]
}
```

- `policySource` 为 `project` 或 `cli`（使用 `--policy` / `--strict` 覆盖时为 `cli`）；`graphs[].phases` 同时包含 `constexpr` 与 `scheduled` 两个阶段的节点、拓扑序与歧义候选；
- 返回码：`0` 通过（松判无结构错误 / 严判唯一确定性成立），`1` 存在结构错误、跨阶段反向约束或严判歧义。

## 3. `check pins`

```bash
npm run sim -- check pins -p project.json --json pins.json --quiet
npm run sim -- check pins -p project.json --strict --quiet
```

| 选项                   | 说明                                                               |
| ---------------------- | ------------------------------------------------------------------ |
| `--project, -p <文件>` | 工程 JSON 路径（必填）                                             |
| `--set <path=值>`      | 覆盖参数，可重复                                                   |
| `--json <文件>`        | 写出空引脚检查结果 JSON                                            |
| `--strict`             | 存在任何空引脚（含提醒）即视为不通过（返回码 1）                   |
| `--quiet`              | 无 `--json` 时把 JSON 打印到标准输出；有 `--json` 时不打印文件路径 |

检查工程顶层与自定义组件定义内部的空引脚（跳过内置组件内部图）：

- 必需输入未连接且没有 `inputValues` 设定值 → `error`（返回码 1）；
- 可选输入未连接、输出未连接（未使用）→ `warning`（默认不影响返回码，`--strict` 下返回 1）；
- 跳过系统端口 `__trigger` / `__done`、组件输入 / 输出接口的外部自动端口、示波器可选通道；
- 已通过 `inputValues` 设定常数的未接线输入不视为空引脚；
- 顺序连线 `orderEdges` 不是端口 / 数据连线，不参与空引脚检查（不视为输入接线或输出使用），也不会被 `check pins` 报错。

输出：

```json
{
  "project": "工程路径",
  "name": "工程名",
  "ok": true,
  "strict": false,
  "summary": {
    "total": 1,
    "errors": 0,
    "warnings": 1,
    "unconnectedInputs": 0,
    "unconnectedOutputs": 1
  },
  "pins": [
    {
      "scopeKind": "project",
      "scope": "工程「工程名」",
      "blockId": "gain_1",
      "blockName": "增益",
      "blockType": "gain",
      "direction": "output",
      "portId": "y",
      "portLabel": "y",
      "portKind": "number",
      "reason": "unused-output",
      "severity": "warning",
      "message": "「增益」输出 y（y）未连接（未使用）"
    }
  ]
}
```

- 自定义组件内部的空引脚带 `scopeKind: "component"` 与 `componentId`；
- 返回码：`0` 没有必需输入缺失（或仅提醒且未启用 `--strict`），`1` 存在错误（或 `--strict` 下存在任何空引脚）；
- 修改已有工程后建议执行；提醒项要判断是修改遗漏还是有意保留，不要盲目短接未使用输出。

## 4. `check layout`

```bash
npm run sim -- check layout -p project.json --quiet
```

| 选项                   | 说明                                         |
| ---------------------- | -------------------------------------------- |
| `--project, -p <文件>` | 工程 JSON 路径（必填）                       |
| `--set <path=值>`      | 覆盖参数，可重复                             |
| `--json <文件>`        | 写出结构化布局结果 `{ project, ok, issues }` |
| `--quiet`              | 通过时不输出说明，只保留结果                 |

检查节点重叠、间距与接口方向；返回码：`0` 表示布局通过，`1` 表示存在重叠、间距过小或接口方向问题。顺序连线不参与布局依赖计算（不因此移动节点），`orderEdges` / `orderPolicy` 保持不变。

```bash
npm run sim -- check layout -p project.json --json layout.json --quiet
```

## 5. `check autolayout`

```bash
npm run sim -- check autolayout -p project.json --write --quiet
npm run sim -- check autolayout -p project.json --out project.layout.json --quiet
```

| 选项                   | 说明                                         |
| ---------------------- | -------------------------------------------- |
| `--project, -p <文件>` | 工程 JSON 路径（必填）                       |
| `--out <文件>`         | 将自动布局后的工程写到新文件（不修改原文件） |
| `--write`              | 原地覆盖写入工程文件                         |
| `--quiet`              | 不打印写入提示                               |

- 按数据流分层自动排布顶层与各自定义组件定义的节点坐标，自底向上处理组件嵌套，让外层扁平模式组件的展开框尺寸与内部最终布局一致；
- 按节点真实高度估算占位（端口行 / 参数行 / 探针读数区 / 扁平组件展开框），不改变仿真语义与参数，只更新节点 `position`；
- 不指定 `--out` / `--write` 时把自动布局后的工程 JSON 打印到标准输出；
- `--out` 与 `--write` 只能二选一，且只能与 `check autolayout` 一起使用；
- 推荐 AI 生成 / 修改工程后先 `check autolayout --write`（保留顺序约束），再 `check pins` 检查空引脚、`check order` 检查执行顺序 / 严判（严判工程加 `--policy strict`），最后 `check layout` 校验。
