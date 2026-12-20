# 规范维护清单

> 对应规范第 11 节；仅在维护 LoopSong 工程规范或内置库时参考。

## 11. 维护清单

每次修改以下内容时，必须同步更新本 Skill 的 `references/` 与 `CHANGELOG.md`：

- `Project` / `BlockInstance` / `Connection` / `ComponentDefinition` / `FunctionModuleDefinition` / `FunctionInstanceConfig` 的字段或校验规则；
- 基础元件库的 type、端口、参数、默认值、运行时行为；
- 内置组件库的 id、输入 / 输出、参数、默认值，或新增 / 删除组件；
- 内置函数库的 id、接口、参数、默认值、方法签名，或新增 / 删除函数对象模块；
- 触发、反馈、单位延迟、constexpr、导入解析等仿真语义；
- 便捷导入字段（如 `componentId`、`moduleId`、旧 `userFunction` 的 `functionId`）或迁移规则；
- `presentation` 展示模式、组件 `presentation: "node" | "group"` 分组展现（含组件框不重叠布局规则）或 `signals` 信号别名规则；
- `testbench` 字段、事件（`at / when / after`）、全部指标类型（含 `expression` / 跨工况 / 保护与恢复）、窗口与评估规则，或命令行 `--evaluate` / `--sweep` / `--events` / `--at-tick` / `--at-seconds` / `--summary` / `--trace` / `--validate` / `--list-*` / `--describe-block` 的参数与输出结构（同步 `references/tuning.md` 与 `references/cli.md`）；
- 自定义函数对象源码静态校验规则（`acorn` 导出 / 参数数量 / getter 字段检查）；
- `examples/` 中示例工程与预期输出。
