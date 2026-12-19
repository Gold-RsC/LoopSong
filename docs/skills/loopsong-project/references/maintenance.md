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
- `testbench` 字段、指标类型 / 评估规则，或命令行 `--evaluate` / `--sweep` / `--summary` / `--trace` 的参数与输出结构（同步 `references/tuning.md` 与 `references/cli.md`）。
