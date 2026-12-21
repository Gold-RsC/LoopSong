# 校验与常见错误

> 对应规范第 9–10 节：导入流程、语义校验、常见错误修复与生成前检查清单。

## 9. 导入、校验与常见错误

与用户协作调试约定：

- AI 只负责产出 / 修改完整工程 JSON；导入、运行和界面操作由用户完成，不需要也不应输出快捷键或界面操作步骤说明。
- 工程为单个 UTF-8 `.json` 文件（`version: 1`）；`meta.updatedAt` 由软件维护，不影响生成语义；其余字段保持第 2 节契约。
- 用户反馈校验或运行问题时，依据诊断中的元件 id / 类型、端口、tick、输入值与参数定位并修正完整 JSON，再交给用户重新导入。
- 工程必须自包含、可重复导入运行；不依赖浏览器本地保存、草稿恢复、最近工程等界面功能来保证正确性。

导入与校验流程：

1. 生成并返回完整的 `.json` 工程文件。
2. 由用户导入 LoopSong。
3. 若校验或编译失败，诊断会按字段路径或元件 / 端口列出错误；据此修改 JSON。
4. 修复后返回完整工程 JSON，由用户重新导入运行。

运行错误定位：

- 运行时出现 `NaN` / `±Infinity`，或块函数抛出异常，仿真会立即停止，并在诊断中给出元件名与类型、输出端口、tick / 时间、当时的输入值、参数值以及可能原因。
- 常见原因：除以 0、`sqrt` / `ln` 等定义域外运算、数值溢出、反馈发散、旧函数实现抛错，以及函数对象源码解析失败、`init` 初始化失败或方法执行失败。
- `divide` / `mod` 块在分母为 0 时按约定输出 0；如果希望暴露问题，应让后续运算产生非有限值，或改用函数实现并显式抛错。
- 错误发生后仿真是从半完成 tick 停止的；修正参数或拓扑后应让用户从干净状态重新运行验证。

内置解析：

- 组件实例的 `componentId` 是 `builtin.*` 时，自动补定义；
- `functionCall` 节点的 `params.moduleId` 是 `builtin.module.*` 时，自动补齐对应内置函数对象模块定义；
- 旧 `userFunction` 块的 `params.functionId` 是内置旧函数 id 时，按兼容路径自动展开；
- 自定义组件 / 自定义函数对象不会被猜测，必须完整提供（组件写入 `components`，函数对象写入 `functionModules`）；
- 如果工程里已有同 ID 的 `builtin.*` 组件或 `builtin.module.*` 函数对象旧副本，导入时会被替换成当前内置实现；
- 工程再次导出时会把补齐的内置定义一并写出；如需保持生成文件精简，可以不写或删除 `components` 中 id 以 `builtin.` 开头的项，以及 `functionModules` 中 id 以 `builtin.` 开头的内置函数对象，导入时仍会自动补齐。

常见错误：

| 现象 / 诊断                                                            | 原因与修复                                                                                                                                                                                                                                              |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `未知元件类型「xxx」`                                                  | `type` 拼写错误；参考第 5 节。                                                                                                                                                                                                                          |
| `引用的组件不存在`                                                     | 自定义组件的完整定义没有放进 `components`。                                                                                                                                                                                                             |
| `必需输入 xx 未连接`                                                   | 补齐连线或在 `inputValues` 中填写设定值；组件实例的所有必需输入都必须连接或设定（`__trigger` 除外）。                                                                                                                                                   |
| `端口 xx 被重复连接`                                                   | 一个输入端口只能接一条线；用 `sum` 汇合。                                                                                                                                                                                                               |
| `触发 __trigger 只能连接一个触发来源` / `作用域汇合`                   | 每个 `__trigger` 只允许一个来源；多条触发链汇合被拒绝，请用 bool 标志 + 逻辑运算 + `triggerOut` 解耦后接唯一 `__trigger`。                                                                                                                              |
| `触发依赖不能形成环路`                                                 | 触发不是数据，不允许触发回边/触发环；改用 bool / 数据标志跨作用域，或把反馈改为数据 / bool 环。                                                                                                                                                         |
| `只有接入 __trigger 的节点才提供 __done 输出`                          | 根作用域节点没有 `__done`；先为该节点接入触发源 / 上游 `__done`，或删除失效的 `__done` 连线。                                                                                                                                                           |
| `连线 ... 源端口不存在` / `目标端口不存在`                             | 端口 id 拼写错误；组件窗口用 `out1` 而不是标签；getter 输出端口必须已在其 `params.outputs` 中选择。                                                                                                                                                     |
| `重复的元件 id` / `重复的连线 id`                                      | ID 在同一张图内必须唯一。                                                                                                                                                                                                                               |
| `组件接口 ... 没有接口块`                                              | 组件定义缺少 `componentInput` / `componentOutput` 别名块。                                                                                                                                                                                              |
| `组件接口 id 重复` / `参数 id 重复或保留`                              | 组件接口或参数 id 冲突；组件接口不能使用保留系统端口名 `__trigger` / `__done`，组件参数不能叫 `componentId`。                                                                                                                                           |
| `组件存在循环引用`                                                     | 组件嵌套不能形成环。                                                                                                                                                                                                                                    |
| `组件内部暂不支持示波器 / 数显笔`                                      | 把 `scope` 或 `probe` 移到顶层；组件内部只能放可执行的数据处理 / 控制块。                                                                                                                                                                               |
| `函数定义无效` / `必须绑定 Update`                                     | 旧 `userFunction` 需补齐 `functionDefinition`、`implementation` 与 `bindings.update`；新工程改用 `functionCall` + `functionModules`。                                                                                                                   |
| `函数对象「...」没有方法「xxx」`                                       | 检查 `params.moduleId`、`params.method` 是否存在于工程 `functionModules` 或内置 `builtin.module.*`；内置函数对象不提供 `setGains` / `setOutput` / `setFrequency` / `getOutput` 等动态 setter，初始化配置写 `functionInstances.initArgs`，读状态使用 getter 节点。 |
| `函数对象模块 ...`（重复 id / 方法名 / 参数 id / 缺少源码 / 保留端口） | 按第 7.2 节规则修正：模块 id、方法名、参数 id 唯一；`source` 非空；方法、getter 字段与参数 id 不能使用保留系统端口名。                                                                                                                                  |
| 函数对象模块缺少 getter 警告 / 源码中未找到 getter 函数                | 每个函数对象模块必须提供特殊固定钩子 getter（默认 `get`），并在 `getter.fields` 声明可选输出字段；新工程请补齐。                                                                                                                                        |
| `getter 字段「xxx」不存在` / getter 输出字段选择无效                   | `functionCall.params.outputs` 必须是模块 `getter.fields` 中 id 的数组（无重复）；getter 节点只生成已选字段的输出端口。                                                                                                                                  |
| `连线 ... 类型不匹配`                                                  | 触发输出只能连接触发或 bool 使能输入；`number` / `bool` 等非触发输出不能连接触发；触发输出不能连接 `number` 输入。触发转数据用 `triggerToData`，数据/bool 转触发用 `triggerOut`。                                                               |
| `输入设定值端口 ... 不存在或不支持设定值`                              | `inputValues` 的键必须是有效的普通输入端口 id，且不能包含 `__trigger` / `__done`；端口接线后对应设定值自动停用。                                                                                                                                        |
| 输出非有限数值（NaN / Inf）                                            | 检查除零、发热 / 指数溢出、短路负载；引擎会在运行时中断并报错。                                                                                                                                                                                         |
| `constexpr ... 将按普通元件运行`                                       | 标记但输入不是常数 / 组件内部未全部标记；去掉标记或补齐常数条件。                                                                                                                                                                                       |
| `严判失败：...存在并列可执行节点 ...`（`order-ambiguous`）             | 工程 `orderPolicy: "strict"`，当前图某阶段（constexpr 或逐拍调度）有多个零入度候选节点。运行 `npm run sim -- check order -p <工程.json> --policy strict --json order.json --quiet` 查看 `graphs[].phases[].ambiguities[].ready` 候选；用最少量 `orderEdges` 或调整依赖消除歧义后重跑 `check order --policy strict` 与 `check validate`（均返回 0）。不要擅自把 `strict` 改成 `loose` 或添加冗余顺序线；确实无法消除时向用户说明原因由其决定。 |
| `顺序约束不能形成环路：A → B → C → A` / `顺序依赖形成环路`             | 顺序连线与数据 / 触发 / 其他顺序边组成环；含顺序边的环一律非法。检查 `orderEdges` 是否与既有依赖反向，删除冲突边；纯数据 / bool 反馈环不需要顺序连线，保持直接连接由引擎延迟一拍。                                                                   |
| `顺序连线 ... 冗余：既有依赖已保证 A 先于 B ...`                       | 已有数据 / 触发 / 顺序路径能推出该先后，删除这条 `orderEdges`；不要给数据链、普通控制链或所有独立节点加顺序线。                                                                                                                                         |
| `顺序连线 ... 无效：目标 ... 为 constexpr 阶段节点 ...`               | 出现了 `逐拍调度节点 → 已折叠 constexpr` 的反向顺序约束；删除 / 反向调整该边，或删除目标的 constexpr 标记（仅标记未实际折叠的节点按逐拍处理）。`constexpr → 逐拍` 是冗余提醒不阻断；`constexpr ↔ constexpr` 合法。                                      |
| `顺序连线 ... 的源 / 目标元件不存在`                                   | 顺序连线 `from` / `to` 必须是同一张图内的 block id；所有图内节点（含组件实例、`scope`、`probe`、组件接口 / 参数块）都可作为端点；首版不支持跨组件边界排序（顶层 `orderEdges` 不能引用组件内部块，需写在组件定义内部 `orderEdges`）。                       |
| 同一函数实例多个调用共享状态顺序不确定                                 | 若语义必须同 tick 先更新后读取：只需要纯排序（不传播冻结）时添加最少量 `orderEdges`（如 `update → getter`）；需要门控 / 冻结联动时让 update 接入 `__trigger` 再用 `update.__done → getter.__trigger`。不要用触发链充当纯排序线。                              |
| 波形不动 / 一直是 0                                                    | 检查参考源参数、必需输入是否连接、组件是否被 `__trigger` 门控；作用域节点被冻结时不读取输入。                                                                                                                                                           |

---

## 10. 生成前检查清单

- [ ] 根对象 `version` 为 `1`，`meta.name`、`meta.createdAt`、`meta.updatedAt` 非空。
- [ ] `global.tickRate` 是 1–1,000,000 的整数；`global.mode` 默认必须是 `"realtime"`，只有用户明确要求离线批量 / 尽快运行时才写 `"max"`。
- [ ] 每个块都有 `id`、`type`、`name`、`position`、`params`（块实例不写 `trigger` 字段）。
- [ ] 所有块 / 组件 / 函数对象模块 `id` 使用不重复的英文 / 数字 / 下划线唯一标识（如 `gain_1`、`component_1`、`function_1`）；中文名称只写在 `name` / `label`，不作为引用键。
- [ ] 所有 `id` 在同一张图内唯一；所有 `connection.id` 唯一。
- [ ] 每个输入端口最多一条连线；所有必需输入已连接或已通过 `inputValues` 提供设定值；bool / trigger 输入的设定值只能是 `0` / `1`。
- [ ] 端口 id 使用定义中的 id，不是界面标签。
- [ ] 所有组件实例都写了 `params.componentId`；自定义组件定义完整；端口 `kind`（number/bool/trigger）与实际信号语义一致。
- [ ] 所有组件实例必需输入已连接或已在 `inputValues` 中提供设定值；需要门控时连接 `__trigger`；每个 `__trigger` 只有一个来源，触发链用 `__done → __trigger` 串联或扇出，不存在触发环。
- [ ] 根作用域节点（未接 `__trigger`）没有也不使用 `__done`；接入 `__trigger` 的节点才通过系统输出 `__done` 延续作用域；组件定义不声明 `__trigger` / `__done`。
- [ ] 内置算法优先使用函数库：与内置组件能力等价时使用 `functionCall` + `builtin.module.*` 而不是 `builtin.diansai-*` 组件，以减少运行时展开块并提高仿真速度。
- [ ] 函数调用节点写 `params.{moduleId, method, instanceId}`；自定义函数对象完整写入 `functionModules`，内置 `builtin.module.*` 可省略并自动补齐；`methods` 的 `inputs` / `outputs` 与 template 源码行为严格一致（`update` 返回 `Float_t` 时只声明返回的那 1 个输出端口，如 `out` / `duty` / `thd` / `magnitude` / `average`；返回 `void` 时无输出端口；`out` 结构体其余字段经 getter 读取，void `reset` 不声明输出，`dataReady` 等触发方法输出声明 `kind: "trigger"`）；不调用动态 setter；需要初始化参数时写入 `functionInstances`（按 `module.params` 顺序传 `init`，运行中不动态改）。
- [ ] 自定义函数对象必须导出 `init` 与特殊 getter（默认 `get`），JSON 写入 `getter: {name,label?,fields:[...]}`；getter 调用节点写 `params.method` 为 getter 名并写 `params.outputs` 选中字段；同 tick 更新后读取用 `update.__done → getter.__trigger`（此时 update 已接入 `__trigger`）；测量类模块（正弦分析器 / 功率计 / DC Meter / THD）用 `update.__done → dataReady().__trigger`、`dataReady().data_ready → getter.__trigger` 在就绪时读取 out 字段，未触发时 getter 冻结保持。
- [ ] 连线类型合法：触发输出只连接触发或 bool 使能输入，非触发输出不连接触发，触发输出不连接 `number` 输入；触发用于数值计算时经 `triggerToData` 显式转 0/1。
- [ ] `scope` 与 `probe`（数显笔）只出现在顶层；`scope` 至少连接一个通道，`probe` 的 `u` 已连接或设定。
- [ ] 数据 / bool 反馈环直接连接即可；没有为了“断开反馈环”而滥用 `unitDelay`，只有算法明确需要一拍状态（历史值 / 延迟线）时才使用；触发边不构成反馈环。
- [ ] 充分利用库函数：内置算法、滤波、测量、控制器与标准功率级等价能力均用 `functionCall` + `builtin.module.*`，没有把内置算法展开成基础块或重复写成内置组件。
- [ ] 功率级已封装为函数：标准功率级使用内置功率级函数对象，自定义功率级写入 `functionModules`（`init` 配置参数、`update` 输出 `v_out` / `i_L` 等），未在顶层拆开功率器件。
- [ ] 其他部分适当组件化解耦：控制环组合、调制 / 模式切换、保护 / 均流、测量调理等独立子系统按需封装为组件并语义化命名，未把单个函数调用或单个块包成空壳组件；需要画布分组展示时开启扁平模式（`flatMode: true`），关键信号有 `signals` 别名（详见 `building.md` §8.7）。
- [ ] 开启工程扁平模式（`flatMode: true`）时，组件框（分组框）不与其他元件或其他扁平组件框重叠（由 `check layout` / 自动布局保证）；组件输入输出、参数、触发与 `__done` 以及嵌套组件均按组件语义校验。
- [ ] 常量源之外没有随意标记 constexpr；被 `__trigger` 门控的块、`functionCall`（含 getter）与 `probe` 不标记 constexpr。
- [ ] 读取并保留工程 `orderPolicy`（缺省 `loose` 松判）；严判工程不得擅自改松判，且顶层图与各组件定义图的 constexpr / 逐拍调度阶段均满足唯一拓扑序。
- [ ] `orderEdges` 遵循最小必要原则：只在没有既有依赖路径且语义必须同 tick 先后的节点之间补最少量约束；数据 / 触发依赖已确定先后的地方和无语义顺序要求的独立节点不加冗余顺序线；不存在含顺序边的环、自环、重复边、端点缺失或 `逐拍 → 已折叠 constexpr` 反向约束。
- [ ] 顺序连线与触发链职责分离：`__done → __trigger` 只用于触发作用域 / 门控；纯排序使用 `orderEdges`，不占用 `__trigger`、不产生 `__done`、不传播冻结；组件定义内部 `orderEdges` 仅排序组件内部节点，不跨组件边界。
- [ ] 严判工程交付前已运行 `npm run sim -- check order -p <工程.json> --policy strict --json order.json --quiet` 与 `npm run sim -- check validate -p <工程.json> --json validate.json --quiet`，返回码均为 0；松判工程也已运行 `check order` / `check validate` 无结构错误（冗余 warning 已清理或确认）。
- [ ] 文件可被 JSON 解析，没有注释、尾逗号、NaN、Infinity。
- [ ] 自定义函数对象源码通过静态校验：语法、`module.exports` 导出、`init` / 方法参数数量与 getter 字段一致（详见 `functions.md` §7.2）。
- [ ] 每个块的 `position` 明确；生成 / 修改后已执行 `npm run sim -- check autolayout -p <工程.json> --write --quiet` 自动布局（或按自动布局规则排布），节点不重叠、间距合理，组件输入接口在左、输出接口在右。
- [ ] 修改已有工程后已用 `npm run sim -- check pins -p <工程.json> --json pins.json --quiet`（或人工）检查空引脚：没有未处理的必需输入缺失；残留的可选输入未连接 / 未使用输出已连接、清理或在交付说明中说明是刻意保留。
- [ ] 已用 `npm run sim -- check layout -p <工程.json> --quiet` 通过布局检查。
- [ ] 已用 `npm run sim -- sim run -p <工程.json> -n <本次运行的 tick 数> --quiet` 或浏览器导入验证过编译与运行。

可直接给生成 AI 的任务模板：

```text
你是 LoopSong 工程生成器。只输出一个 JSON 文件，不要输出解释或 Markdown 代码围栏。
严格遵守本 Skill 的工程规范与校验规则。
目标：<描述控制对象、拓扑、指标、仿真时长与要观察的量>。
要求：充分利用库函数 functionCall（内置 builtin.module.*）而不是内置组件或展开基础块，运行速度更快、顶层更易读；初始化参数写 functionInstances.initArgs，多实例用 instanceId 区分，节点 name 写清用途；只有用户明确要求组件时才使用内置组件，使用内置组件时只写 params.componentId，不需要展开内部定义；功率级优先直接封装为函数对象（标准功率级用内置功率级模块，自定义功率级写 functionModules）；
global.mode 默认写 "realtime"，只有用户明确要求离线批量 / 尽快运行时才写 "max"；
使用自定义组件时完整写入 components；所有必需输入都要连接或在 inputValues 中填写设定值；
使用函数调用时写 functionCall 引用 moduleId / method / instanceId；自定义函数对象完整写入 functionModules（必须提供 init 与 getter 元数据及源码 getter），内置 builtin.module.* 可省略；需要初始化参数时写入 functionInstances；getter 节点在 params.outputs 写选中字段；
bool / trigger 输入的设定值只能是 0 或 1；组件接口端口按需声明 kind（number/bool/trigger），不使用保留系统端口名 __trigger / __done；
触发作用域：未接 __trigger 的节点处于根作用域且没有 __done；接入 __trigger 后获得 __done，用 __done → 下游.__trigger 延续作用域，不允许多个来源汇合、不允许触发回边成环；跨作用域条件用 bool 标志 + 逻辑运算 + triggerOut 解耦；触发转数值用 triggerToData；
数据 / bool 反馈环直接连线即可，不要为了“断开反馈环”添加 unitDelay；触发边不可成环；只有算法明确需要一拍延迟或历史状态时才使用 unitDelay；
可读性与解耦：充分利用库函数——内置算法 / 滤波 / 测量 / 控制器 / 标准功率级直接放 functionCall 调用 builtin.module.*；功率级可直接封装为函数对象（内置功率级模块或自定义 functionModules），不要拆成基础元件堆在顶层；其他控制环组合、调制 / 模式切换、保护 / 均流、测量调理等独立子系统适当封装为组件解耦并语义化命名，避免空壳组件；需要分组展开显示组件内部时写 flatMode: true（参考 building.md §8.7），扁平组件框与其它元件 / 扁平组件框不能重叠，组件端口、参数、触发与 __done 保持组件语义；
修改已有工程时注意空引脚：完成修改后运行 npm run sim -- check pins -p <文件> --json pins.json --quiet 检查未连接输入 / 未使用输出，补齐必需输入或清理无用残块，可选输入与未使用输出要确认是否修改遗漏，不要盲目短接未使用输出；
执行顺序：先读工程 orderPolicy（缺省 loose）；数据 / 触发依赖已能确定先后时不加 orderEdges，只在没有既有依赖路径且语义必须同 tick 先后的节点对（如同实例函数调用的更新后读取）补最少量 orderEdges；顺序线不传数据、不占 __trigger、不产生 __done、不传播冻结；__done → __trigger 仅用于触发作用域链；含顺序边的环非法，纯数据 / bool 反馈环仍直接连接；
严判工程（orderPolicy: "strict"）必须保证顶层图与各组件定义图在 constexpr 阶段与逐拍调度阶段均有唯一拓扑序，不得擅自改成 loose；交付前运行 npm run sim -- check order -p <文件> --policy strict --json order.json --quiet 与 npm run sim -- check validate -p <文件> --json validate.json --quiet（均返回 0），有并列可执行节点时补最少量 orderEdges 或调整依赖；松判工程也运行 check order / check validate 确认无结构错误并清理冗余顺序线；
最后按第 10 节检查清单自检；生成后先执行 npm run sim -- check autolayout -p <文件> --write --quiet 自动布局（保留 orderPolicy / orderEdges），再按第 10 节检查清单自检；环境允许时用 npm run sim -- check layout -p <文件> --quiet 与 npm run sim -- sim run -p <文件> -n 100 --quiet 做无界面验证。
```

---
