---
name: loopsong-project
description: 为 LoopSong 创建、修改、调参或排查控制系统工程 JSON。Use when the user asks to generate a LoopSong project, convert a control-system / 电赛 requirement into LoopSong JSON, edit an existing LoopSong .json, tune parameters against design goals, or fix LoopSong validation or simulation errors.
---

# LoopSong 工程生成与调试

本 Skill 用于生成、修改与调试 LoopSong 控制系统工程 JSON（单个 `version: 1` 的 UTF-8 文件）。

本目录是**自包含 Skill**：`SKILL.md` + `references/`。将整个 `loopsong-project` 目录复制到目标项目的 `.claude/skills/loopsong-project/`（或任意 AI 工具可读取的 skills 目录）即可直接使用，不依赖 LoopSong 仓库中的其他文件。

## 参考文件导航

按任务需要读取对应文件，无需一次载入全部：

| 文件                                                                               | 内容                                                                                              | 何时读取                                   |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| [`references/project-format.md`](references/project-format.md)                     | 交付标准、最小工程、顶层结构与 ID 规则、块实例、连线与执行语义                                    | 生成或修改任何工程前必读                   |
| [`references/blocks.md`](references/blocks.md)                                     | 基础元件库：信号源、触发、数学 / 对象、逻辑、示波器 / 数显笔、兼容块                              | 选择或连接基础元件时                       |
| [`references/components.md`](references/components.md)                             | 内置组件目录、组件随工程导入、自定义组件定义                                                      | 使用内置组件或封装自定义组件时             |
| [`references/functions.md`](references/functions.md)                               | 对象式函数对象、`init` / getter、内置函数目录、自定义函数与旧 `userFunction` 兼容                 | 使用函数库或编写自定义函数时               |
| [`references/building.md`](references/building.md)                                 | 仿真搭建：tickRate、开环 / 闭环、级联、功率级、constexpr、可读性 / 组件化硬性规则、布局、完整示例 | 设计拓扑与搭建仿真时                       |
| [`references/cli/overview.md`](references/cli/overview.md)                         | 命令行总览：模块 / 子命令、通用选项、返回码与旧版兼容                                             | 需要命令行入口或帮助时                     |
| [`references/cli/sim.md`](references/cli/sim.md)                                   | `sim run / sim summary / sim trace` 选项、输出、摘要与 trace                                      | 试跑、导出信号 / 摘要 / trace 时           |
| [`references/cli/eval.md`](references/cli/eval.md)                                 | `eval evaluate / eval sweep` 选项、评估与扫描 JSON 输出                                           | 按指标评估或批量扫描时                     |
| [`references/cli/check.md`](references/cli/check.md)                               | `check validate / check layout` 校验与布局审计                                                    | 校验工程或布局时                           |
| [`references/cli/query.md`](references/cli/query.md)                               | `query signals / query functions / query block` 结构化查询                                        | 查询信号、函数对象或元件定义时             |
| [`references/cli/overrides.md`](references/cli/overrides.md)                       | `--set` / 事件 / scenario 参数覆盖路径                                                            | 需要覆盖参数或写事件时                     |
| [`references/events.md`](references/events.md)                                     | 统一事件模型（at / when / after）、CLI 事件参数与结果回执                                         | 需要动态工况、参数跳变或事件链时           |
| [`references/testbench/overview.md`](references/testbench/overview.md)             | testbench 字段、工况、窗口与评估得分规则                                                          | 定义验收目标或解释评估结果时               |
| [`references/testbench/metrics.md`](references/testbench/metrics.md)               | 指标通用字段与基础 / 波形 / 功率 / 谐波 / 相位 / 保护指标                                         | 选择指标或核对计算口径时                   |
| [`references/testbench/expressions.md`](references/testbench/expressions.md)       | 表达式指标 `expression` 语法、变量与函数                                                          | 需要组合多信号计算指标时                   |
| [`references/testbench/cross-scenario.md`](references/testbench/cross-scenario.md) | 跨工况指标 `scenarioDifference / scenarioRatio / scenarioErrorPercent`                            | 需要比较负载调整率或多个工况时             |
| [`references/tuning.md`](references/tuning.md)                                     | AI 调参流程建议、文档导航与示例工程                                                               | 需要按指标迭代参数或定位异常时             |
| [`references/validation.md`](references/validation.md)                             | 导入流程、语义校验、常见错误修复、生成前检查清单                                                  | 导入失败、校验报错或交付前自检时           |
| [`references/debugging.md`](references/debugging.md)                               | 运行时诊断字段、问题分类与协作调试流程                                                            | 用户反馈运行错误、波形异常或需要迭代修正时 |
| [`references/maintenance.md`](references/maintenance.md)                           | 规范维护清单                                                                                      | 仅在维护 LoopSong 自身规范 / 内置库时参考  |
| [`examples/README.md`](examples/README.md)                                         | 4 个完整示例工程（控制展示 / 功率指标 / 跨工况 / 事件）与预期输出                                 | 想参考可运行样例或验证命令行时             |

## 工作流

1. **明确任务与工程约束**
   - 新建工程：确认控制对象、目标指标、关键参数、观测信号与仿真节拍；信息不足时选用合理默认并说明关键假设。
   - 修改已有工程：保留与需求无关的 block id、实例 id、布局、组件定义与 `signals` 别名。
   - 排查问题：先读取用户提供的工程 JSON 与诊断 / 运行错误。
   - **功能域分组与可读性**：把功率级、控制环（控制器 / 电压外环 / 电流内环等）、调制 / 模式切换、保护 / 均流等功能域分别封装为组件并语义化命名；需要在一张画布里分组展示时，开启工程扁平模式（工程 JSON 顶层 `"flatMode": true`，或在工程设置中打开「扁平模式」）——组件框即分组区域，框内是真实可交互的内部结构。
2. **按导航读取规范**
   - 生成 / 修改前先读 `references/project-format.md`，再按使用内容读取 `blocks` / `components` / `functions` 与 `building`。
   - 需要命令行校验时读 `references/cli/overview.md`，再按模块读取 `references/cli/` 下的 `sim.md` / `eval.md` / `check.md` / `query.md`；校验或运行报错时读 `references/validation.md` 与 `references/debugging.md`。
3. **产出完整工程 JSON**
   - 根节点固定 `version: 1`，包含完整 `blocks` / `connections` 及必要的 `components` / `functionModules` / `functionInstances`。
   - 内置算法优先使用 `functionCall` + `builtin.module.*` 内置函数对象；按 `building.md` §8.7 封装可复用的控制环节。
   - 功能域分组与展示：按控制环（参考 / 误差 / PI/QPR / 软启动 / 限幅等）、功率级、调制 / 模式切换、保护 / 均流等功能域封装为组件，端口与块命名语义化；需要按功率、控制等功能域分组展示时开启工程扁平模式（顶层 `"flatMode": true`）：所有组件以类似分组的轻量虚线框展开真实可交互的内部结构，仍保持组件端口 / 参数 / 触发 / `__done` 与嵌套语义；被控对象 / 功率级也可用单个黑盒 `plant` 表示；关键观测 / 调参信号写 `signals` 别名。
   - 所有工程都遵守触发作用域与反馈延迟规则。
   - **生成 / 修改后先自动布局**：环境提供 `npm run sim` 时，输出完整工程 JSON 后先执行 `npm run sim -- check autolayout -p <工程.json> --write --quiet` 自动排布顶层与组件内部节点并写回，再执行 `npm run sim -- check layout -p <工程.json> --quiet` 校验布局；没有命令行工具时按自动布局规则手写坐标（开启扁平模式时组件按展开框尺寸留白，不与元件或其它扁平组件框重叠，节点不重叠且间距 ≥16px）。
4. **校验、试跑与调参（环境支持时）**
   - 在 LoopSong 仓库中可用 `npm run sim -- check layout -p <工程.json> --quiet` 与 `npm run sim -- sim run -p <工程.json> -s 2 --json ...` 校验试跑；需要按指标调参时按 `references/tuning.md` 与 `references/cli/eval.md` 使用 `eval evaluate / eval sweep / sim summary / sim trace` 与事件参数；没有命令行工具时按 `references/validation.md` 的检查清单逐项自检。
5. **协作调试**
   - 按 `references/debugging.md` 根据诊断定位并返回修正后的完整 JSON；可用 `examples/` 中的最小工程对照预期输出。

## 核心约束

- 默认只交付完整工程 JSON；不凭空发明元件 / 组件 / 函数模块 id 或端口 id。
- 同类型元素（元件 / 组件 / 函数对象）用不重复的英文 / 数字 / 下划线 `id`（如 `gain_1`、`component_1`、`function_1`、`pi_update_1`）作为唯一标识；中文只写在 `name` / `label` 显示名中。
- 不修改内置组件 / 函数对象定义，也不要求把内置内容写入本地组件库 / 函数库。
- 触发关系单父来源、不允许触发环；数据 / bool 反馈环直接连接，不要额外插入 `unitDelay`。
- 可读性与分组：按控制、功率、调制 / 保护等功能域把子系统封装为组件并语义化命名；需要分组展开展示时开启扁平模式（`flatMode: true`），组件框即分组区域；关键信号写 `signals` 别名（详见 `building.md` §8.7）。
- 扁平模式是工程级画布开关（工程 JSON 顶层 `"flatMode": true`，工程设置中可开关），开启后组件以轻量虚线框展开真实可交互的内部节点、端口与连线，内部块可选中、拖动、连线并在属性面板编辑；用组件 + 扁平模式即可替代旧 `groups` 对功率、控制等功能域分组展示，不再使用 `groups` / `group` / `role` 元数据与组件级 `presentation` 字段；扁平组件框不得与其它元件或其它扁平组件框重叠；自动布局与 `check layout` 均遵守该规则。组件嵌套时内部块参数绑定 `$param`、输入输出、触发与 `__done` 递归适配。
- 不输出界面操作步骤、菜单路径或快捷键说明；只提供工程 JSON 与必要的参数 / 假设说明。
