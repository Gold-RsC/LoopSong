# 参数覆盖路径

> `--set`、`eval evaluate / eval sweep`、事件 action 与 `testbench.scenarios[].overrides` 共用同一套路径语法。

| 路径                                        | 作用                                                                |
| ------------------------------------------- | ------------------------------------------------------------------- |
| `blockId.param`                             | 顶层块 `params.param`（组件实例参数同样用实例块 id）                |
| `blockId.inputValues.port`                  | 顶层块未连接输入的设定值（值必须是有限数值）                        |
| `instance:<instanceId>.<param>`             | 已有函数实例 `functionInstances[*].initArgs`                        |
| `function:<moduleId>#<instanceId>.<param>`  | 函数实例 `initArgs`；实例不存在时自动创建                           |
| `component:<componentId>.<blockId>.<param>` | 组件定义内部块的 `params`（事件运行时映射到所有已实例化的运行时块） |

- 值按 JSON 解析；无法解析为 JSON 时作为普通字符串（如 `sine`）；
- 运行时事件修改 `blockId.param` / `inputValues` / `initArgs` / `component:` 均不重置 tick；
- 路径非法时命令行返回用法错误（返回码 `2`），testbench 中属于配置错误（`failureKind: "config"`）。
