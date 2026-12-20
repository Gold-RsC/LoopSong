---
name: loopsong-project
description: 为 LoopSong 创建、修改、调参或排查控制系统工程 JSON。Use when the user asks to generate a LoopSong project, convert a control-system / 电赛 requirement into LoopSong JSON, edit an existing LoopSong .json, tune parameters against design goals, or fix LoopSong validation or simulation errors.
---

# LoopSong 工程生成与调试

本 Skill 用于生成、修改与调试 LoopSong 控制系统工程 JSON（单个 `version: 1` 的 UTF-8 文件）。

本目录是**自包含 Skill**：`SKILL.md` + `references/`。将整个 `loopsong-project` 目录复制到目标项目的 `.claude/skills/loopsong-project/`（或任意 AI 工具可读取的 skills 目录）即可直接使用，不依赖 LoopSong 仓库中的其他文件。

## 参考文件导航

按任务需要读取对应文件，无需一次载入全部：

| 文件                                                           | 内容                                                                                                                    | 何时读取                                     |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| [`references/project-format.md`](references/project-format.md) | 交付标准、最小工程、顶层结构与 ID 规则、块实例、连线与执行语义                                                          | 生成或修改任何工程前必读                     |
| [`references/blocks.md`](references/blocks.md)                 | 基础元件库：信号源、触发、数学 / 对象、逻辑、示波器 / 数显笔、兼容块                                                    | 选择或连接基础元件时                         |
| [`references/components.md`](references/components.md)         | 内置组件目录、组件随工程导入、自定义组件定义                                                                            | 使用内置组件或封装自定义组件时               |
| [`references/functions.md`](references/functions.md)           | 对象式函数对象、`init` / getter、内置函数目录、自定义函数与旧 `userFunction` 兼容                                       | 使用函数库或编写自定义函数时                 |
| [`references/building.md`](references/building.md)             | 仿真搭建：tickRate、开环 / 闭环、级联、功率级、constexpr、可读性 / 组件化硬性规则、布局、完整示例                       | 设计拓扑与搭建仿真时                         |
| [`references/cli.md`](references/cli.md)                       | 命令行仿真、布局检查、信号导出与参数覆盖                                                                                | 需要校验、试跑或导出数据时                   |
| [`references/tuning.md`](references/tuning.md)                 | 设计目标（testbench）、统一事件（at/when/after）、指标 / 表达式 / 跨工况、参数扫描、摘要、trace、查询命令与 AI 调参流程 | 需要评估指标、动态事件、批量扫描或定位异常时 |
| [`references/validation.md`](references/validation.md)         | 导入流程、语义校验、常见错误修复、生成前检查清单                                                                        | 导入失败、校验报错或交付前自检时             |
| [`references/debugging.md`](references/debugging.md)           | 运行时诊断字段、问题分类与协作调试流程                                                                                  | 用户反馈运行错误、波形异常或需要迭代修正时   |
| [`references/maintenance.md`](references/maintenance.md)       | 规范维护清单                                                                                                            | 仅在维护 LoopSong 自身规范 / 内置库时参考    |
| [`examples/README.md`](examples/README.md)                     | 4 个完整示例工程（控制展示 / 功率指标 / 跨工况 / 事件）与预期输出                                                       | 想参考可运行样例或验证命令行时               |

## 工作流

1. **明确任务与展示模式**
   - 新建工程：确认控制对象、目标指标、关键参数、观测信号与仿真节拍；信息不足时选用合理默认并说明关键假设。
   - 修改已有工程：保留与需求无关的 block id、实例 id、布局、组件定义与展示元数据。
   - 排查问题：先读取用户提供的工程 JSON 与诊断 / 运行错误。
   - **展示模式**：如果用户要求“显式看控制怎么控制 / 不要封装控制器 / 软件视角 / 控制链路展示”或工程 `presentation.mode === "control-flow"`，采用**控制展示模式**，写 `presentation.mode: "control-flow"` 并读取 `building.md` §8.7 的控制展示规则；否则采用默认 `compact` 紧凑复用模式。
2. **按导航读取规范**
   - 生成 / 修改前先读 `references/project-format.md`，再按使用内容读取 `blocks` / `components` / `functions` 与 `building`。
   - 需要命令行校验时读 `references/cli.md`；校验或运行报错时读 `references/validation.md` 与 `references/debugging.md`。
3. **产出完整工程 JSON**
   - 根节点固定 `version: 1`，包含完整 `blocks` / `connections` 及必要的 `components` / `functionModules` / `functionInstances`。
   - `compact` 模式：优先使用 `functionCall` + `builtin.module.*` 内置函数对象，按规范组件化。
   - `control-flow` 模式：参考、误差、PI/QPR、软启动、限幅、模式切换、保护 / 均流等控制环节显式呈现在顶层，用 `role` / `group` / `groups` / `comment` 说明控制结构，信号直接用英文语义块 id + 端口（如 `plant.y`）引用；被控对象 / 功率级可用单个黑盒 `plant`。
   - 所有模式都遵守触发作用域与反馈延迟规则。
4. **校验、试跑与调参（环境支持时）**
   - 在 LoopSong 仓库中可用 `npm run sim -- -p <工程.json> --audit-layout --quiet` 与 `--seconds 2 --json ...` 校验试跑；需要按指标调参时按 `references/tuning.md` 使用 `--evaluate / --sweep / --summary / --trace / --events`；没有命令行工具时按 `references/validation.md` 的检查清单逐项自检。
5. **协作调试**
   - 按 `references/debugging.md` 根据诊断定位并返回修正后的完整 JSON；可用 `examples/` 中的最小工程对照预期输出。

## 核心约束

- 默认只交付完整工程 JSON；不凭空发明元件 / 组件 / 函数模块 id 或端口 id。
- 同类型元素（元件 / 组件 / 函数对象）用不重复的英文 / 数字 / 下划线 `id`（如 `gain_1`、`component_1`、`function_1`、`pi_update_1`）作为唯一标识；中文只写在 `name` / `label` 显示名中。
- 不修改内置组件 / 函数对象定义，也不要求把内置内容写入本地组件库 / 函数库。
- 触发关系单父来源、不允许触发环；数据 / bool 反馈环直接连接，不要额外插入 `unitDelay`。
- 可读性规则按 `presentation.mode` 判定：`compact` 遵守封装阈值；`control-flow` 不强制封装控制块，按控制展示清单自检。
- 不输出界面操作步骤、菜单路径或快捷键说明；只提供工程 JSON 与必要的参数 / 假设说明。
