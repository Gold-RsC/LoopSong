# 运行时诊断与协作调试

当用户反馈导入失败、校验错误、运行报错或波形 / 数值与预期不符时使用本文件。AI 只负责修改工程 JSON，不输出界面操作步骤或快捷键。

## 协作流程

1. **收集信息**
   - 读取用户提供的工程 JSON、报错文本或诊断信息；确认用户期望的稳态值 / 波形 / 观测信号。
   - 若只提供现象，优先让用户提供校验错误或运行诊断中的元件 id、端口、tick、输入与参数；没有时先按常见原因检查。

2. **按错误类型定位**

| 类型               | 诊断特征                                                                     | 修正方式                                                                                  |
| ------------------ | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| JSON / schema 错误 | 非合法 JSON、版本不为 `1`、缺少字段 / 字段类型错误                           | 按错误中的字段路径修正；参见 `project-format.md` 与 `validation.md`                       |
| 引用无法解析       | 未知元件类型、组件 / 函数模块 / 方法不存在                                   | 对照 `blocks.md`、`components.md`、`functions.md` 修正类型或补齐自定义定义                |
| 语义校验错误       | 必需输入未连接、端口重复连接、触发多来源 / 触发环、getter 字段非法、布局问题、顺序约束结构错误 / 超阶段反向 | 对照 `validation.md` 常见错误表修复拓扑、参数或布局                                 |
| 顺序约束 / 严判错误 | `order-ambiguous`（严判存在并列可执行节点）、`order-cycle`、`order-redundant`、`order-backward-from-scheduled-to-constexpr` | 用 `check order --policy strict --json` 定位 `ready` 候选，补最少量 `orderEdges` 或调整依赖；删除冗余 / 冲突顺序线，不擅自改 `orderPolicy` |
| 编译 / 运行错误    | 诊断给出元件 id / 类型、端口、tick / 时间、当时的输入值与参数                | 检查对应表达式、参数范围、除零 / 定义域 / 溢出、反馈发散与函数对象源码 / `init` 失败      |
| 波形或数值不符     | 无报错，但 RMS / 峰值 / 跟踪 / 启动时间不符合目标                            | 检查参考极性与量纲、`tickRate`、限幅、触发冻结阈值、反馈延迟、控制器参数与函数 `initArgs` |

3. **用命令行复现（环境支持时）**
   - 优先使用 `npm run sim -- check layout -p <工程.json> --quiet` 排除布局问题；执行顺序或严判 / 松判报错时先运行 `npm run sim -- check order -p <工程.json> --policy strict --json order.json --quiet` 查看每张图各阶段的 `order` / `ambiguities[].ready` 与 `issues[]`（用工程自身模式时去掉 `--policy strict`）。
   - 运行 `npm run sim -- sim run -p <工程.json> -s 2 --json <结果.json> --quiet` 验证可编译且无 NaN / Inf；需要看具体信号时加 `--signal <blockId.port>` 或 `npm run sim -- query signals -p <工程.json>`，需要试参数时加 `--set path=value`（支持顶层参数、输入设定值、函数实例 `initArgs` 与组件内部块参数）。
   - 波形 / 数值异常时用 `npm run sim -- sim summary -p <工程.json> --signal <信号> --json <结果.json> --quiet` 查看 min/max/mean/rms/频率与首末值；需要定位具体块时用 `npm run sim -- sim trace -p <工程.json> --trace <文件>`（可配 `--trace-tick <tick>`）查看执行顺序、冻结跳过原因、饱和 / 近零除事件与逐块输入输出。
   - 工程定义了 `testbench` 时用 `npm run sim -- eval evaluate -p <工程.json> --quiet` 对照指标与违例（`failureKind` 区分 metric / config / runtime），用 `npm run sim -- eval sweep -p <工程.json> --sweep <path=...>` 批量扫描候选参数；用 `--at-tick` / `--at-seconds` / `--events` 复现动态工况；用 `check validate --json --quiet` / `query signals --json` / `query functions --json` / `query block <type>` 做机器可读检查；完整语法见 [`cli/overview.md`](cli/overview.md)、[`tuning.md`](tuning.md)。
   - 命令行固定在 `max` 模式下尽快推进；关注实时性、触发节奏或波形显示的问题仍应回到实际运行环境确认。

4. **修改与返回**
   - 在现有工程上修复时，保留无关的 block id、实例 id、组件定义与布局；只改导致问题的参数、拓扑或源码。
   - 返回**完整工程 JSON**，并简短说明修改点与假设。不要只给补丁片段或界面操作说明。

## 常见排查要点

- **触发作用域冻结**：检查目标块 `__trigger` 的来源、触发模式（电平 / 边沿）、内部触发器件的周期；被冻结时数据输出保持、触发输出清零。
- **反馈环相位 / 稳定性**：数据 / bool 回边由引擎自动延迟一拍；不要为了断开反馈环再插入 `unitDelay`，除非算法本来就需要额外一拍状态延迟。
- **函数对象 init 参数**：`functionInstances.initArgs` 在实例创建 / 复位 / 重新初始化时传入 `init`；若改了 `initArgs` 仍表现旧行为，确认 `moduleId`、`instanceId` 与参数 id 对应正确。
- **触发环报错**：`__trigger` / `__done` / 触发信号参与的有向环会被拒绝；跨作用域条件改用 bool 标志 + 逻辑运算 + `triggerOut` 解耦。
- **严判失败（存在并列可执行节点）**：`check order --policy strict --json` 的 `graphs[].phases[].ambiguities[].ready` 给出同一阶段同时就绪的候选节点；只给确实需要语义先后的节点对补最少量 `orderEdges`（`from` 先于 `to`），再跑 `check order --policy strict` 与 `check validate` 确认返回 0。不要为了过严判把所有节点两两连起来，也不要擅自把 `orderPolicy` 从 `strict` 改成 `loose`；如果用户明确同意松判或 v1 跨组件边界无法消除歧义，说明原因并保留用户决定。
- **顺序约束报环**：含顺序边的有向环（与数据 / 触发 / 其他顺序边组成）必须删除或反向冲突边；纯数据 / bool 反馈环不需要顺序线，直接连接由引擎延迟一拍。若只是已有依赖能确定先后，删除冗余 `orderEdges` 即可（`order-redundant` warning 不阻断但应清理）。
- **顺序连线看似不生效**：确认 `from` / `to` 位于同一张图；组件实例作为端点会展开为内部全部块整体先于 / 后于对端节点，跨组件边界需改在组件定义内部添加 `orderEdges`；检查是否有 `__trigger` 冻结（顺序线不传播冻结，但被冻结节点自身会跳过）；检查目标是否已实际折叠为 `constexpr`（`逐拍 → constexpr` 会报错）。可用 `sim trace` / `check order` 的 `graphs[].phases[].order` 确认调度顺序。
- **布局审计失败**：调整节点坐标使节点不重叠、组件输入在左 / 输出在右，并留出走线空间；不要通过修改拓扑规避布局问题。
- **只读约束**：不要为了让工程跑起来而修改内置组件 / 函数对象本身或把内置定义另存到本地库。
