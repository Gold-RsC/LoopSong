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
| [`references/cli/overview.md`](references/cli/overview.md)                         | 命令行总览：模块 / 子命令、通用选项、返回码与参数兼容                                             | 需要命令行入口或帮助时                     |
| [`references/cli/sim.md`](references/cli/sim.md)                                   | `sim run / sim summary / sim trace` 选项、输出、摘要与 trace                                      | 试跑、导出信号 / 摘要 / trace 时           |
| [`references/cli/eval.md`](references/cli/eval.md)                                 | `eval evaluate / eval sweep` 选项、评估与扫描 JSON 输出                                           | 按指标评估或批量扫描时                     |
| [`references/cli/check.md`](references/cli/check.md)                               | `check validate / check order / check pins / check layout / check autolayout` 校验、执行顺序 / 严判检查、空引脚检查与布局审计 | 校验工程、检查执行顺序 / 空引脚或布局时 |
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
   - 修改已有工程：保留与需求无关的 block id、实例 id、布局、组件定义、`signals` 别名、`orderPolicy` 与 `orderEdges`；**修改后必须注意有没有没有用到的空引脚**（未连接输入、未使用输出、失效的组件接口 / 参数），环境可用时运行 `npm run sim -- check pins -p <工程.json> --json pins.json --quiet` 逐项检查：必需输入缺失必须补齐或清理残留元件，可选输入 / 未使用输出要确认是有意保留还是修改遗漏，不要盲目短接。
   - **读取执行顺序判定模式 `orderPolicy`**（缺省 `"loose"` 松判）：松判不要求唯一拓扑序；严判（`"strict"`）要求每张图（工程顶层 + 各组件定义）的 constexpr 阶段与逐拍调度阶段均存在唯一拓扑序，存在并列可执行节点会被校验拒绝。AI **不得擅自把 `strict` 改成 `loose`**；受 v1 边界限制无法消除歧义时报告原因并请用户决定。
   - 排查问题：先读取用户提供的工程 JSON 与诊断 / 运行错误。
   - **可读性与解耦**：充分利用库函数——内置算法 / 滤波 / 测量 / 控制器 / 标准功率级直接使用 `functionCall` + `builtin.module.*`；功率级可直接封装为函数对象（内置功率级模块或自定义 `functionModules`）；其他相对独立的子系统（控制环组合、调制 / 模式切换、保护 / 均流、测量调理等）适当封装为组件解耦并语义化命名；需要在一张画布里分组查看组件内部结构时，开启工程扁平模式（工程 JSON 顶层 `"flatMode": true`，或在工程设置中打开「扁平模式」）。
2. **按导航读取规范**
   - 生成 / 修改前先读 `references/project-format.md`，再按使用内容读取 `blocks` / `components` / `functions` 与 `building`。
   - 需要命令行校验时读 `references/cli/overview.md`，再按模块读取 `references/cli/` 下的 `sim.md` / `eval.md` / `check.md` / `query.md`；校验或运行报错时读 `references/validation.md` 与 `references/debugging.md`。
3. **产出完整工程 JSON**
   - 根节点固定 `version: 1`，包含完整 `blocks` / `connections` 及必要的 `components` / `functionModules` / `functionInstances`。
   - 充分利用库函数：内置算法、滤波器、测量、控制器（含 PID 族 / QPR、阈值保护、CV/CC、下垂等）与标准功率级一律优先写成 `functionCall` + `builtin.module.*`（目录见 `functions.md`；初始化参数写 `functionInstances.initArgs`，多实例用 `instanceId` 区分，节点 `name` 写清用途），不要把算法拆成基础块，也不要复制组件内部图。
   - 测量类函数对象按 template 语义使用：`sin-analyzer` / `power-meter` 的 `update` 没有输出，`goertzel` / `thd` / `dc-meter` / `spwm` 的 `update` 只返回模板返回值（`magnitude` / `thd` / `average` / `duty`）；`out` 字段通过 getter 读取，需要数据就绪时用 `update.__done → dataReady().__trigger` 与 `dataReady().data_ready → getter.__trigger` 触发链（getter 只在就绪时刷新）。
   - 功率级直接封装成函数：半桥 Buck / Boost、四管 Buck-Boost、全桥单相逆变直接使用对应内置功率级函数对象（`builtin.module.half-bridge-buck` 等）；非标准功率级写成自定义函数对象写入 `functionModules`（`init` 配置 L / C / R / fsw / dead_time / 初值等，`update(d, vin)` 输出 `v_out` / `i_L` / `i_in` 等），一个 `functionCall` 节点即可，不在顶层展开功率器件。
   - 其他部分适当组件化包装解耦：把控制环组合（外环 / 内环、误差 + 限幅等）、调制 / 模式切换、保护 / 均流（可复用 `builtin.diansai-protect` 等内置组件作为子块）、测量调理（`lpf` / `notch` / `thd` 等）等相对独立的子系统封装为组件，端口与参数语义化、必要时嵌套；简单的单个函数调用或单个块不要包成空壳组件。需要分组展开查看组件内部时可开启工程扁平模式（顶层 `"flatMode": true`）：所有组件以类似分组的轻量虚线框展开真实可交互的内部结构，仍保持组件端口 / 参数 / 触发 / `__done` 与嵌套语义；关键观测 / 调参信号写 `signals` 别名。
   - 所有工程都遵守触发作用域与反馈延迟规则。
   - **顺序约束遵循最小必要原则**：数据 / 触发 / 既有顺序依赖已经能确定 `A → … → B` 先后时，无需添加 `orderEdges`；只有两个节点没有既有依赖路径、但业务语义必须同 tick 严格先后（如同一个函数对象实例的多个调用 / getter 共享状态、无输入 / 有副作用调用需要排序）时，才补最少量 `orderEdges`（顶层 `orderEdges: [{ id, from, to }]`，组件定义内部图同样可写自己的 `orderEdges`）；不要给所有独立节点两两加顺序连线，不要用 `__done → __trigger` 充当纯排序线（那会进入触发作用域并传播冻结）。顺序连线只影响调度拓扑序，不传数据、不占端口、不创建 `__done`、不传播冻结、不是触发源。
   - **constexpr 端点**：顺序连线允许 `constexpr ↔ constexpr`（控制常量阶段求值先后）；`constexpr → 普通调度节点` 天然满足（冗余提醒，不阻断）；`普通调度节点 → 已折叠 constexpr` 报错；仅标记但未被实际折叠的 `constexpr` 节点按普通调度节点处理；所有同一张图内的节点（含组件实例、示波器、数显笔、组件接口 / 参数块）均可作为顺序端点；组件实例作为端点时按复合节点处理（其内部全部展开块整体先于 / 后于对端节点）；首版不支持跨组件边界排序（顶层 `orderEdges` 不能连到组件内部块，需在组件定义内部图添加）。
   - **生成 / 修改后先自动布局**：环境提供 `npm run sim` 时，输出完整工程 JSON 后先执行 `npm run sim -- check autolayout -p <工程.json> --write --quiet` 自动排布顶层与组件内部节点并写回（保留 `orderEdges` / `orderPolicy`），再执行 `npm run sim -- check pins -p <工程.json> --json pins.json --quiet` 检查空引脚，再执行 `npm run sim -- check order -p <工程.json> --json order.json --quiet` 检查顺序约束与判定模式（严判工程必须使用 `--policy strict` 验证通过），最后执行 `npm run sim -- check layout -p <工程.json> --quiet` 校验布局；没有命令行工具时按自动布局规则手写坐标（开启扁平模式时组件按展开框尺寸留白，不与元件或其它扁平组件框重叠，节点不重叠且间距 ≥16px），并人工检查修改后是否留下未连接 / 未使用的空引脚。
4. **校验、试跑与调参（环境支持时）**
   - 在 LoopSong 仓库中可用 `npm run sim -- check layout -p <工程.json> --quiet`、`npm run sim -- check validate -p <工程.json> --json validate.json --quiet` 与 `npm run sim -- sim run -p <工程.json> -s 2 --json ...` 校验试跑；需要按指标调参时按 `references/tuning.md` 与 `references/cli/eval.md` 使用 `eval evaluate / eval sweep / sim summary / sim trace` 与事件参数；没有命令行工具时按 `references/validation.md` 的检查清单逐项自检。
   - **严判工程交付前必须通过**：`npm run sim -- check order -p <工程.json> --policy strict --json order.json --quiet` 返回 0，且 `npm run sim -- check validate -p <工程.json> --json validate.json --quiet` 返回 0（`check validate` 同样执行工程 `orderPolicy`，严判歧义会作为 error 阻塞编译与运行）。若存在并列可执行节点，优先补最少量 `orderEdges` 或调整依赖，而不是删约束或改松判。
5. **协作调试**
   - 按 `references/debugging.md` 根据诊断定位并返回修正后的完整 JSON；可用 `examples/` 中的最小工程对照预期输出。

## 核心约束

- 默认只交付完整工程 JSON；不凭空发明元件 / 组件 / 函数模块 id 或端口 id。
- 同类型元素（元件 / 组件 / 函数对象）用不重复的英文 / 数字 / 下划线 `id`（如 `gain_1`、`component_1`、`function_1`、`pi_update_1`）作为唯一标识；中文只写在 `name` / `label` 显示名中。
- 不修改内置组件 / 函数对象定义，也不要求把内置内容写入本地组件库 / 函数库。
- 触发关系单父来源、不允许触发环；数据 / bool 反馈环直接连接，不要额外插入 `unitDelay`。
- 执行顺序：先看 `orderPolicy`（缺省 `loose`）；默认拓扑序已能推出先后时不加 `orderEdges`，只在无既有依赖且语义必须同 tick 先后时补最少量顺序约束。顺序连线只进入调度拓扑排序：不传数据、不占端口、不产生 `__done`、不进入触发作用域、不传播冻结；`__done → __trigger` 仅用于触发作用域 / 门控链。任何含顺序边的环都是错误；纯数据 / bool 反馈环仍自动延迟一拍。冗余 `orderEdges` 会产生 warning，应删除。组件定义内部 `orderEdges` 展开生效，首版不支持跨组件边界排序。修改已有工程保留原 `orderPolicy` / `orderEdges`，`check autolayout` / `check layout` / `check pins` 不改变或误报顺序约束。
- 严判 / 松判：`orderPolicy: "strict"` 的工程必须保证顶层图与各组件定义图的 constexpr 阶段、逐拍调度阶段均有唯一拓扑序；constexpr 端点按阶段处理（`constexpr ↔ constexpr` 允许并排序，`constexpr → 逐拍` 天然满足、冗余提醒，`逐拍 → 已折叠 constexpr` 错误，仅标记未折叠按逐拍处理）。不得擅自改 `strict` 为 `loose`；交付前运行 `check order -p <工程.json> --policy strict --json order.json --quiet` 与 `check validate -p <工程.json> --json validate.json --quiet`，返回码必须均为 0。
- 可读性与解耦：充分利用函数库（内置算法 / 控制器 / 滤波 / 测量 / 标准功率级用 `functionCall` + `builtin.module.*`）；功率级直接封装为函数对象（内置功率级模块或自定义 `functionModules`）；其他独立子系统（控制环组合、调制 / 模式切换、保护 / 均流、测量调理等）适当封装为组件解耦并语义化命名，避免空壳组件；需要按分组查看组件内部时开启扁平模式（`flatMode: true`），关键信号写 `signals` 别名（详见 `building.md` §8.7）。
- 修改已有工程时检查空引脚：`check pins` 会列出未连接输入与未使用输出（必需输入缺失为错误，可选输入 / 未使用输出为提醒）；修改后必须处理错误并逐项确认提醒，不要把无用残块或悬空必需输入留在工程中，也不要为了消除提醒强行短接未使用输出。
- 扁平模式是工程级画布开关（工程 JSON 顶层 `"flatMode": true`，工程设置中可开关），开启后组件以轻量虚线框展开真实可交互的内部节点、端口与连线，内部块可选中、拖动、连线并在属性面板编辑；控制、保护、测量等分组的展示统一通过组件 + 扁平模式实现，工程 JSON 不使用 `groups` / `group` / `role` 元数据与组件级 `presentation` 字段；扁平组件框不得与其它元件或其它扁平组件框重叠；自动布局与 `check layout` 均遵守该规则。组件嵌套时内部块参数绑定 `$param`、输入输出、触发与 `__done` 递归适配。
- 不输出界面操作步骤、菜单路径或快捷键说明；只提供工程 JSON 与必要的参数 / 假设说明。
