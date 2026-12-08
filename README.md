# 控制系统仿真器（Control Simulator）

浏览器端可视化控制系统仿真 / 调参工具：节点连线画布、Scratch 式拖拽手感、20k tick/s 顺序吞吐、PID / QPR 控制器、变量 / 函数发生器 / 示波器。

> **当前状态：M0（脚手架 + 许可）完成。** 画布拖拽、仿真引擎与示波器将在后续里程碑实现。
> 需求与决策以 [策划书.md](./策划书.md) 为准。

## 目标特性

- **节点 / 连线画布**：拖拽搭建 `函数发生器 → 求和 → PI → QPR → LC → 示波器` 等控制回路。
- **20k 吞吐**：1 s 墙钟内按 tick 顺序完成 20,000 个仿真 tick（不是 UI 刷新率，不跳 tick）。
- **控制器**：P-only / PI / PD / PID / PR / QPR，支持 `period` / `offset` 触发、限幅与抗饱和。
- **确定性**：相同工程 + 相同种子 + 相同 tickRate 结果可复现；仿真禁用 `Math.random()`。
- **Web Worker**：仿真不占用 UI 主线程，UI 保持 30–60 fps。
- **纯浏览器端**：MVP 无后端，静态部署，数据不离开本机。
- **可复现**：工程 JSON 保存 / 加载（后续里程碑）。

## 技术栈

- 构建：Vite + TypeScript（严格模式）
- UI：React 18（当前阶段已接入）
- 计划接入：React Flow（画布）、Zustand + Immer（状态）、uPlot（示波器）、Comlink（Worker RPC）、zod（校验）、seedrandom（确定性噪声）
- 质量：ESLint、Prettier、Vitest（单元测试）、Playwright（E2E，M1 起）

## 快速开始

要求 Node.js `^20.19.0 || >=22.12.0`（Vite 8 要求）。

```bash
npm install
npm run dev            # 开发服务器，默认 http://localhost:5173
npm run build          # 类型检查 + 生产构建（输出 dist/）
npm run preview        # 预览生产构建
npm run test           # Vitest 单元测试
npm run lint           # ESLint
npm run format         # Prettier 格式化
npm run license:check  # 生产依赖许可证审计（license-checker）
```

## 目录结构

```
simulation/
  index.html
  src/
    main.tsx            # 入口
    App.tsx             # 三栏布局装配
    index.css           # 深色主题与布局
    editor/
      Toolbar.tsx       # 顶部工具栏（运行控制 / 状态 / 保存加载 / 关于）
      Palette.tsx       # 静态元件库
      paletteData.ts    # 元件清单数据
      Canvas.tsx        # 画布骨架
      Inspector.tsx     # 属性面板骨架
      AboutDialog.tsx   # 关于 / 开源致谢弹窗
    scope/
      ScopePanel.tsx    # 示波器面板骨架（M2 接入 uPlot）
  tests/
    unit/               # Vitest 单元测试
```

策划书 9.2 节中的 `store/`、`schema/`、`engine/` 等目录将在对应里程碑创建。

## 里程碑

| 里程碑 | 内容                                            | 状态    |
| ------ | ----------------------------------------------- | ------- |
| M0     | 脚手架、三栏布局、静态元件库、空画布、许可文件  | ✅ 完成 |
| M1     | 画布 / 编辑器（React Flow、保存加载、撤销重做） | 计划中  |
| M2     | Worker 引擎 + 基础块 + 20k 调度 + 示波器        | 计划中  |
| M3     | PID / PR / QPR 控制器                           | 计划中  |
| M4     | 被控对象 / 示波器完善                           | 计划中  |
| M5     | 函数发生器 / 变量 / 持久化                      | 计划中  |
| M6     | 性能 / 测试 / 文档 / 许可证检查                 | 计划中  |

## 许可证与第三方致谢

- 本项目以 **MIT** 许可证开源，全文见 [LICENSE](./LICENSE)。
- 第三方组件清单：[THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。
- 第三方许可证全文：[LICENSES/](./LICENSES/)。
- 应用内「关于 / 致谢」页同步展示许可证信息。
- 本项目不允许混入 GPL / AGPL 代码；商业软件仅作行为与交互参考，不复制、不反编译。

新增依赖后必须同步更新 `THIRD_PARTY_NOTICES.md` 与 `LICENSES/`，并运行 `npm run license:check`。

## 文档

- [策划书.md](./策划书.md)：需求、已锁定决策、接口规格、里程碑与验收标准。
