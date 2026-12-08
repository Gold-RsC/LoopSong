# 贡献指南

感谢你关注 LoopSong。本文说明本地开发、测试和提交 PR 的约定。

## 开发环境

- Node.js `^20.19.0 || >=22.12.0`（推荐最新 LTS）
- npm（仓库使用 `package-lock.json`）
- E2E 默认使用系统 Microsoft Edge；CI 使用 Playwright Chromium

```bash
git clone <仓库地址>
cd <仓库目录>
npm install
npm run dev
```

## 常用命令

```bash
npm run dev            # 开发服务器
npm run build          # 类型检查 + 生产构建
npm run test           # Vitest 单元 / 集成 / 示例测试（67 项）
npm run test:all       # 单元测试 + 性能基准
npm run test:e2e       # Playwright E2E
npm run test:bench     # 20k tick/s 吞吐基准（100 / 200 块）
npm run lint           # ESLint
npm run format         # Prettier 写入
npm run format:check   # Prettier 检查
npm run license:check  # 生产依赖许可证审计
npm run verify         # lint + test + build + license:check
```

UI 或交互相关改动请在提交前运行 `npm run test:e2e`。没有 Edge 时：

```bash
PLAYWRIGHT_CHANNEL=chromium npm run test:e2e
```

## 代码约定

- TypeScript 严格模式；优先复用 `src/engine`、`src/schema` 与 `src/store` 中已有的类型和工具。
- 仿真路径必须保持确定性：不要使用 `Math.random()`、`Date.now()` 或不稳定排序；噪声统一走 `src/engine/noise.ts`。
- 控制器实现需与 `策划书.md` 和 STM32 模板的约定保持一致；新增算法请补充单元测试。
- 新增元件要同时更新 `src/blocks/catalog.ts`、运行时工厂/实现和相应测试。
- 新增示例放入 `src/examples/library.ts`，并在 `tests/unit/examples.test.ts` 中覆盖稳定性与关键结果。
- 依赖必须为 MIT / ISC / Apache-2.0 / BSD 等宽松许可证；不允许混入 GPL / AGPL 代码。

## 提交规范

提交信息使用 gitmoji 格式，示例：

```text
:sparkles: feat: 新增 QPR 控制器块
:bug: fix: 修复示波器触发抖动
:memo: docs: 补充控制算法说明
:white_check_mark: test: 增加示例稳定性测试
```

常用类型见 `.gitmessage`。建议一个提交只做一件事，并在正文说明行为变化和验证方式。

## PR 清单

- [ ] 已阅读 `策划书.md` 中相关约束
- [ ] 新增 / 修改行为有对应测试
- [ ] `npm run verify` 通过
- [ ] UI 改动已运行 `npm run test:e2e`
- [ ] 没有引入 GPL / AGPL 依赖
- [ ] 提交信息符合 gitmoji 规范

如果 PR 涉及界面变化，欢迎附上亮色 / 暗色主题截图或录屏。

## 许可证

提交代码即表示同意以本项目的 [MIT License](LICENSE) 发布。
