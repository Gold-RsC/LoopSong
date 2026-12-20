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

- `{ project, name, ok, formatErrors, issues, compile: { ok, simulation, issues }, layout?, presentation, signals, testbench }`；
- 会执行 `decodeProject` → `hydrateBuiltinProject` → `applyOverrides` → `compileProject`；指定 `--audit-layout` 时同时附加布局问题；
- 返回码：`0` 无错误，`1` 有错误。

## 2. `check layout`

```bash
npm run sim -- check layout -p project.json --quiet
```

| 选项                   | 说明                                         |
| ---------------------- | -------------------------------------------- |
| `--project, -p <文件>` | 工程 JSON 路径（必填）                       |
| `--set <path=值>`      | 覆盖参数，可重复                             |
| `--json <文件>`        | 写出结构化布局结果 `{ project, ok, issues }` |
| `--quiet`              | 通过时不输出说明，只保留结果                 |

检查节点重叠、间距与接口方向；返回码：`0` 表示布局通过，`1` 表示存在重叠、间距过小或接口方向问题。

```bash
npm run sim -- check layout -p project.json --json layout.json --quiet
```

## 3. `check autolayout`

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

- 按数据流分层自动排布顶层与各自定义组件定义的节点坐标，自底向上处理组件嵌套，让外层分组展现组件的展开框尺寸与内部最终布局一致；
- 按节点真实高度估算占位（端口行 / 参数行 / 探针读数区 / 分组组件展开框），不改变仿真语义与参数，只更新节点 `position`；
- 不指定 `--out` / `--write` 时把自动布局后的工程 JSON 打印到标准输出；
- `--out` 与 `--write` 只能二选一，且只能与 `check autolayout` 一起使用；
- 推荐 AI 生成 / 修改工程后先 `check autolayout --write`，再 `check layout` 校验。
