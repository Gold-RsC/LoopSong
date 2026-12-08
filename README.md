# LoopSong（控制系统仿真器）

**LoopSong** — 浏览器端可视化控制系统仿真 / 调参工具：节点连线画布、Scratch 式拖拽手感、20k tick/s 顺序吞吐、PID / QPR 控制器、变量 / 函数发生器 / 示波器。

> **当前状态：v1.3.0，M0–M6 全部完成。** MVP 功能、20k 吞吐、测试、文档与许可证检查均已验收。
> 需求与决策以 [策划书.md](./策划书.md) 为准。

## 目标特性

- **节点 / 连线画布**：拖拽搭建 `函数发生器 → 求和 → PI → QPR → LC → 示波器` 等控制回路。
- **20k 吞吐**：1 s 墙钟内按 tick 顺序完成 20,000 个仿真 tick（不是 UI 刷新率，不跳 tick）。
- **控制器**：P-only / PI / PD / PID / PR / QPR，支持 `period` / `offset` 触发、限幅与抗饱和。
- **信号源**：正弦 / 余弦 / 方波 / 三角 / 锯齿 / 脉冲 / 阶跃 / 斜坡 / 直流 / 噪声，幅值 / 频率 / 相位 / 偏置可接变量，带软启动包络。
- **变量**：初始值、高斯噪声方差、确定性种子、可写输入；同种子结果可复现。
- **确定性**：相同工程 + 相同种子 + 相同 tickRate 结果可复现；仿真禁用 `Math.random()`。
- **Web Worker**：仿真不占用 UI 主线程，UI 保持 30–60 fps。
- **纯浏览器端**：MVP 无后端，静态部署，数据不离开本机。
- **工程文件**：JSON 保存 / 加载，zod 校验，100 步撤销 / 重做。
- **示波器**：通道开关、时基 / Y 倍率 / 触发电平可任意输入，Auto / Normal / Free 触发（边沿 / 电平 / 源），引擎侧固定 30% 预触发位置；暂停显示与 CSV。
- **示例库**：内置 11 个电赛常见搭法（电源、逆变、电机、温控、信号与噪声滤波等），可直接载入运行。
- **主题**：亮色 / 暗色一键切换，选择保存在本机。
- **运行中调参**：参数增量下发，波形即时变化，tick 不归零。

## 技术栈

- 构建：Vite + TypeScript（严格模式）
- UI：React 18、React Flow（画布）
- 状态 / 校验：Zustand + Immer、zod
- 仿真：Web Worker + Comlink、双缓冲信号、最小堆调度、uPlot 示波器、seedrandom 确定性噪声
- 质量：ESLint、Prettier、Vitest（单元测试 + 吞吐基准）、Playwright（E2E）

## 快速开始

要求 Node.js `^20.19.0 || >=22.12.0`（Vite 8 要求）。

```bash
npm install
npm run dev            # 开发服务器，默认 http://localhost:5173
npm run build          # 类型检查 + 生产构建（输出 dist/）
npm run preview        # 预览生产构建
npm run test           # Vitest 单元测试 + 20k 吞吐基准
npm run test:bench     # 单独运行 20k 吞吐基准并输出结果
npm run test:e2e       # Playwright E2E（默认使用系统 Edge）
npm run lint           # ESLint
npm run format         # Prettier 格式化
npm run license:check  # 生产依赖许可证审计（license-checker）
npm run notices        # 重新生成 THIRD_PARTY_NOTICES.md、LICENSES/ 与关于页清单
npm run verify         # lint + test + build + license:check
```

E2E 默认使用系统 Microsoft Edge（`channel: 'msedge'`）。如果机器上没有 Edge，可安装 Playwright Chromium 后使用 `PLAYWRIGHT_CHANNEL=chromium npm run test:e2e`。

## 目录结构

```
simulation/
  index.html
  src/
    main.tsx              # 入口
    App.tsx               # 布局装配、快捷键、工程文件操作
    index.css             # 深色主题、三栏布局、节点与表单样式
    about/
      thirdParty.ts       # 由 npm run notices 生成的组件清单（关于页使用）
    blocks/
      catalog.ts          # 元件目录：端口、默认参数、属性字段
    schema/
      project.ts          # 工程 JSON 类型、zod 校验、编码/解码
      validate.ts         # 语义校验（连线、必需输入、参数范围）
    store/
      projectStore.ts     # 工程状态、撤销重做、历史
      engineStore.ts      # 仿真状态与示波器帧
      persistence.ts      # 文件下载 / 读取
      uiStore.ts          # 提示通知
    engine/
      types.ts            # 引擎 API / 状态 / 帧类型
      api.ts              # Comlink RPC 接口
      client.ts           # UI 侧 Worker 客户端
      worker.ts           # Worker 入口
      host.ts             # 运行循环、实时/尽快调度、状态发布
      compile.ts          # 工程 → 运行时块 + 信号槽
      simulation.ts       # 双缓冲 tick 执行、Scope 帧
      scheduler.ts        # 最小堆周期调度
      scopeBuffer.ts      # 环形缓冲、降采样、CSV
      runtime.ts          # RuntimeBlock / BlockContext
      params.ts           # 参数读取
      noise.ts            # 确定性高斯噪声
      blocks/
        factory.ts        # 元件类型 → 运行时实现
        basic.ts          # 变量 / 函数发生器 / 求和 / 增益 / 示波器
        controllers.ts    # P / PI / PD / PID / PR / QPR 包装
        plants.ts         # 积分 / 一阶 / LC / 状态空间 / 饱和 / 延迟
      controllers/
        pid.ts            # PID 核心：限幅、抗饱和、微分低通
        resonant.ts       # PR / QPR Tustin 离散与状态限幅
    editor/
      Toolbar.tsx         # 运行控制、状态、保存/加载/设置/关于
      Palette.tsx         # 元件库（拖拽或单击添加）
      Canvas.tsx          # React Flow 画布、连线校验、拖放
      Inspector.tsx       # 属性面板（名称/触发/参数）
      ProjectSettingsDialog.tsx
      ExampleLibraryDialog.tsx # 电赛示例库
      DiagnosticsDialog.tsx
      NoticeBar.tsx
      AboutDialog.tsx     # 关于 / 开源致谢
      nodes/BlockNode.tsx # 自定义节点与端口手柄
    examples/
      vcmProject.ts       # 逆变器 VCM 闭环示例工程
      library.ts          # 电赛示例库（VCM / Buck / 电机 / 温控 / 滤波等）
    scope/
      ScopePanel.tsx      # 示波器面板
      UPlotChart.tsx      # uPlot 波形绘制
  scripts/
    generate-notices.mjs  # 第三方许可证清单生成
  tests/
    unit/                 # Vitest 单元测试
    bench/                # 20k 吞吐基准（100 块 / 200 块）
    e2e/                  # Playwright E2E
  .github/workflows/ci.yml # CI：lint / test / build / license / E2E
  BENCHMARK.md            # 吞吐与 UI 响应性结果
```

## 里程碑

| 里程碑 | 内容                                            | 状态    |
| ------ | ----------------------------------------------- | ------- |
| M0     | 脚手架、三栏布局、静态元件库、空画布、许可文件  | ✅ 完成 |
| M1     | 画布 / 编辑器（React Flow、保存加载、撤销重做） | ✅ 完成 |
| M2     | Worker 引擎 + 基础块 + 20k 调度 + 示波器        | ✅ 完成 |
| M3     | PID / PR / QPR 控制器                           | ✅ 完成 |
| M4     | 被控对象 / 示波器完善                           | ✅ 完成 |
| M5     | 函数发生器 / 变量 / 持久化                      | ✅ 完成 |
| M6     | 性能 / 测试 / 文档 / 许可证检查                 | ✅ 完成 |

## 验收结果（2026-12-08，v1.3.0）

| 项目                            | 结果                                                      |
| ------------------------------- | --------------------------------------------------------- |
| `npm run build`                 | ✅ 类型检查 + 静态构建通过                                |
| `npm run test`                  | ✅ 69 项单元 / 集成 / 基准测试（含 11 个示例稳定性测试）  |
| `npm run test:e2e`              | ✅ 23 项 Playwright E2E（Edge）                           |
| `npm run lint` / `format:check` | ✅ 无错误                                                 |
| `npm run license:check`         | ✅ 生产依赖均为 MIT / ISC / Apache-2.0 / BSD 等宽松许可证 |
| 20k 吞吐（100 块 / 8 通道）     | ✅ 约 158 ms（要求 ≤ 1000 ms）                            |
| 20k 吞吐（200 块 / 16 通道）    | ✅ 约 371 ms                                              |
| 生产构建预览                    | ✅ `vite preview` 页面与 JS 资源均 HTTP 200               |
| VCM 示例                        | ✅ 约 23.9 V RMS / 50 Hz，参考与输出基本重合              |
| 示例库                          | ✅ 11 个工程均可编译并稳定运行 2 s                        |
| 确定性                          | ✅ 复位 / 保存加载后 CSV 前 200 点逐点一致                |

详见 [BENCHMARK.md](./BENCHMARK.md)。

## 已知限制

- **所有连线含 1 tick 延迟**（双缓冲设计，策划书 7.3）；反馈调参时需考虑。
- 连续块（积分 / 一阶 / LC / 状态空间）每 tick 更新，`period` 固定为 1、`offset` 固定为 0。
- 表达式发生器属于策划书开放问题，MVP 未实现；固定波形覆盖当前需求。
- 示波器已实现通道开关、时基、Y 倍率、Auto / Normal / Free 触发（边沿 / 电平 / 源）、暂停显示与 CSV；RMS 自动测量尚未实现。
- 状态空间为 SISO + Euler；未做 RK4 / MIMO。
- 运行中只允许修改参数；拓扑、块触发 period / offset 与全局设置需暂停后修改。示波器触发参数可在运行中调整。
- localStorage 自动保存为策划书可选项，当前未启用；工程通过 JSON 手动保存 / 加载。
- 工程格式固定为 `version: 1`；未来结构变更需补充迁移函数。
- MVP 无后端、无多用户、无代码生成（策划书范围外）。
- 前端 bundle 约 600 KB（React Flow 占比较大），静态部署可接受。

## 编辑器操作

- 从左侧元件库拖拽元件到画布，或单击元件快速添加。
- 端口连线：输出端口（右侧）拖到输入端口（左侧）；反馈环允许。
- 选中元件后在右侧编辑名称、`period` / `offset` / 优先级与参数。
- `Delete` 删除选中元件；`Ctrl+D` 复制；`Ctrl+Z` / `Ctrl+Shift+Z` 撤销重做。
- `Ctrl+S` 导出工程 JSON；`Ctrl+O` 加载工程。
- 运行中锁定拓扑与触发编辑，参数修改从下一 tick 生效。
- `Space` 开始 / 暂停，`S` 单步，`R` 复位；实时 / 尽快模式在「设置」中切换。
- 工具栏 ☀ / ☾ 切换亮色 / 暗色主题（localStorage 持久化）。
- 示例库与关于 / 致谢入口位于「设置」，避免主工具栏误触；示例库内置 11 个电赛搭法。
- 示波器：点击通道切换开关；时基（ms）、Y 倍率、触发电平可直接输入任意值，触发模式 / 边沿 / 源在控制栏选择；控制参数运行中即时下发。
- 桥增益等复合环节不再单列，使用 Gain（K = Vdc）组合。
- 节点直接显示关键参数；已连接参数首拍使用设定值，运行后显示并跟随输入实时更新。触发 period / offset 单位为 tick，并显示换算后的 ms。
- 未连接的必需端口显示红点，状态栏「问题」打开诊断，不再弹提示条。
- 连线可拖到目标端口或目标节点主体；也可点击输出手柄后点击目标节点完成连线；起点节点持续高亮。
- 点击连线选中后，按 Delete / Backspace 或在属性面板删除。
- 20k 吞吐基准见 [BENCHMARK.md](./BENCHMARK.md)。

## 示例库

「设置」→「打开示例库」可载入以下电赛常见搭法，全部可直接运行、保存和继续修改：

| 示例                | 主要内容                                                        |
| ------------------- | --------------------------------------------------------------- |
| 单相逆变器 VCM 闭环 | 前馈 + PI 电压外环 + QPR 电流内环 + LC，24V RMS / 50Hz          |
| Buck 恒压变换器     | 12V 阶跃 → 增量 PI 电压环 → 占空比限幅 → Buck LC                |
| Buck 恒流电子负载   | 2A 恒流 → PI 电流环 → Buck LC，观察电流跟踪                     |
| 直流电机调速        | 速度环 PI + 电枢 / 机械状态空间模型                             |
| 温度 PID 控制       | 60°C 阶跃 → 增量 PID → 一阶加热对象，0~100% 限幅                |
| 二阶系统 PID 调参   | ωn=10、ζ=0.1 的欠阻尼对象，练习 Kp / Ki / Kd 与超调             |
| 并网电流环 QPR      | 2A RMS / 50Hz 参考 → QPR → 桥增益 → LC，交流量跟踪              |
| Buck 电压电流双闭环 | 电压外环输出电流参考，电流内环输出占空比                        |
| 直流电机双闭环调速  | 转速外环 + 电流内环，观察限流与调速过程                         |
| 直流电机位置环      | 位置 P + 转速 PI 串级，转速积分得到位置                         |
| 正弦 + 噪声滤波     | 50Hz 正弦叠加可复现噪声，经 100Hz 二阶低通；用 ch1 触发稳定显示 |

VCM 示例拓扑：

```
参考正弦 50 Hz ──► PI 电压外环 ──┐
       │                        ├─► Σ 电流参考 ──► QPR 电流内环 ──► 增益 K=Vdc ──► LC ──► u_o
       ├─► 1/R 电阻前馈 ─────────┤                                           │
       └─► C·ω 电容前馈（余弦）──┘                                           └── 反馈 i_L / u_o
```

- 参数：`U_ref = 33.9 V` 峰值（24 V RMS）、`L = 2 mH`、`C = 10 µF`、`R = 12 Ω`、`Vdc = 48 V`；
- 软启动 0.2 s；PI 输出限幅 ±2 A，QPR 输出（调制）限幅 ±1；
- 模拟结果：输出电压约 23.9 V RMS / 50 Hz，参考与反馈基本重合；示波器 4 通道（参考、u_o、i_L、电流参考）。

## 控制算法与 STM32 模板同步

控制器实现对齐本机模板 `E:/DianSai2026/learning/template`：

- **PI（增量式）**：`Δu = Kp·(e[n] − e[n−1]) + Ki·e[n]`，`u += Δu` 后限幅；`Ki` 按每次触发计（不乘 dt），输出限幅本身即为抗饱和，`initialOutput` 是累加器初值。对应 `control/common/pid/pid.c`。
- **QPR**：Tustin 离散 `G(s) = Kp + 2·Kr·wc·s / (s² + 2·wc·s + w0²)`，`wc` 为 Hz；谐振状态每拍更新，仅对输出限幅。对应 `control/ac/qpr/qpr.c`。
- **扩展**：PD / PID 在增量 PI 上增加微分项 `D = Kd·de/dt`（`Kd` 单位为秒，可对 `-y`，可选一阶低通），按 `ΔD` 累加保持增量结构；PR 为理想谐振扩展；P-only 保持位置式比例。
- **参数端口初值**：函数发生器的幅值 / 频率 / 相位 / 偏置、变量的 `set` 端口连接后，首次触发使用设定值作为初值，之后跟随输入更新；节点上的参数旁带连接标记。

> 模板只包含 PI 与 QPR；PID / PD / PR / P-only 是在同一增量结构上的扩展。

## 确定性验证

- 单元测试覆盖变量 / 函数发生器同种子复现、不同种子不同；
- E2E `tests/e2e/determinism.spec.ts`：同一工程运行 → 复位再运行 → 保存 / 重新加载后运行，导出的 CSV 前 200 点逐点一致；
- 仿真计算不使用 `Math.random()` / `Date.now()`；噪声来自 seedrandom + Box-Muller。

表达式发生器属于策划书开放问题，MVP 暂不提供；固定波形类型覆盖当前调参需求。

## 许可证与第三方致谢

- 本项目以 **MIT** 许可证开源，全文见 [LICENSE](./LICENSE)。
- 第三方组件清单：[THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。
- 第三方许可证全文：[LICENSES/](./LICENSES/)。
- 应用内「关于 / 致谢」页展示全部 50 个运行时依赖（含传递依赖）与直接构建工具的许可证、版本与来源；该清单由 `npm run notices` 生成。
- 本项目不允许混入 GPL / AGPL 代码；商业软件仅作行为与交互参考，不复制、不反编译。

新增依赖后运行 `npm run notices` 重新生成清单，并运行 `npm run license:check`。

## 文档

- [策划书.md](./策划书.md)：需求、已锁定决策、接口规格、里程碑与验收标准。
