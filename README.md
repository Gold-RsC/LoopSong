<div align="center">

<img src="public/favicon.svg" width="80" height="80" alt="LoopSong logo" />

# LoopSong

**在浏览器里搭建、运行和调试控制系统。**

把「信号源 → 控制器 → 被控对象 → 示波器」拖成一张图，实时运行、看波形、调参数。

**[立即在线体验 →](https://gold-rsc.github.io/LoopSong/)**

[![Live Demo](https://img.shields.io/badge/Live%20Demo-online-3ecf8e.svg)](https://gold-rsc.github.io/LoopSong/)
[![CI](https://github.com/Gold-RsC/LoopSong/actions/workflows/ci.yml/badge.svg)](https://github.com/Gold-RsC/LoopSong/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-3ecf8e.svg)](LICENSE)
[![Version](https://img.shields.io/github/package-json/v/Gold-RsC/LoopSong?color=4ea8ff)](package.json)
[![Tests](https://img.shields.io/badge/unit%20tests-504%20passed-3ecf8e.svg)](https://github.com/Gold-RsC/LoopSong/actions/workflows/ci.yml)
[![E2E](https://img.shields.io/badge/e2e-82%20passed-3ecf8e.svg)](https://github.com/Gold-RsC/LoopSong/actions/workflows/ci.yml)
[![React](https://img.shields.io/badge/React-18-61dafb.svg?logo=react&logoColor=white)](package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-6-3178c6.svg?logo=typescript&logoColor=white)](package.json)
[![Vite](https://img.shields.io/badge/Vite-8-646cff.svg?logo=vite&logoColor=white)](package.json)

</div>

![LoopSong 界面](assets/screenshots/editor-dark.png)

## LoopSong 是什么

LoopSong 是一个**纯浏览器运行**的控制系统建模、仿真与调参工具，适合电赛、课程实验和控制算法验证。

不需要安装客户端，也不需要后端。打开网页，拖入几个模块、连好线，就能搭出一个可运行的控制回路：实时查看波形、边跑边调参数，还能逐拍观察信号在系统中的传播过程。

工程以 JSON 文件保存在本机，可以随时导出、分享或继续编辑。

## 能做什么

- **拖拽建模**：用信号源、运算、控制、滤波、测量与功率级等模块搭建系统；按功率、控制等功能域封装组件并开启扁平模式即可分组展示可交互的内部结构（扁平模式下自动布局可「全体」递归排布全部组件内部到最外层，或仅排布选中组件内部）；支持信号别名，端口未接线时可直接设常数。
- **高速仿真**：仿真在 Web Worker 中运行，界面保持流畅；运行中修改参数立即生效，不会重置进度。
- **波形观测**：8 通道示波器支持触发、缩放、游标测量、THD / FFT 分析与 CSV / PNG 导出；数显笔可直接查看单点读数与统计。
- **触发与调试**：支持触发作用域与按拍执行；「调试单步」可按拓扑顺序逐块查看当前 tick 的执行与输出。
- **执行顺序**：用独立顺序层绘制纯排序的 order 连线（不传数据、不触发、不传播冻结，只对必要节点补最少量约束），工程设置支持松判（默认）/ 严判（要求唯一拓扑序）两种执行顺序判定；命令行 `check order` 可检查顺序约束与严判歧义。
- **组件与函数复用**：任意子图可封装为可嵌套组件；内置函数对象库，也支持编写自定义函数对象与 getter。
- **信号与反馈**：自动区分数值、布尔与触发信号；数据反馈回边自动延迟一拍，画布上清晰标出。
- **工程与恢复**：自动草稿、最近工程、文件覆盖保存、外部修改冲突提醒；内置示例工程与新手教程。
- **AI 协同调参**：工程可定义 `testbench` 设计目标、权重指标、动态事件与表达式 / 跨工况验收；命令行支持按指标评估、参数扫描、测量摘要、逐块运行 trace 与结构化校验查询，方便 AI 围绕目标迭代参数。
- **本地优先**：无需账号，不上传工程数据，断网也能使用已打开的页面。

## 快速开始

### 在线使用

打开 **<https://gold-rsc.github.io/LoopSong/>** 即可。

首次进入可点击画布上的「新手教程」，或从「设置 → 新手教程」打开；「文件 → 打开示例库」中有多个现成工程可以直接运行和修改。

### 本地运行

需要 Node.js `^20.19.0 || >=22.12.0`。

```bash
npm install
npm run dev       # 启动开发服务器 http://localhost:5173
npm run build     # 构建静态站点到 dist/
npm run preview   # 本地预览构建结果
```

### 命令行仿真

不打开浏览器也可以运行工程并导出数据：

```bash
npm run sim -- sim run -p project.json -s 2 --csv out.csv
npm run sim -- eval evaluate -p project.json --json eval.json
npm run sim -- eval sweep -p project.json --sweep pi.kp=1..5:0.5 --json sweep.json
npm run sim -- sim run -p project.json -n 40000 --at-tick 4000:load.current=5 --json result.json
npm run sim -- check autolayout -p project.json --write
npm run sim -- check order -p project.json --policy strict --json order.json --quiet
npm run sim -- --help
```

## 文档

- [用户教程](docs/tutorial.md)：从第一个控制回路到仿真、示波器、组件、函数、触发作用域、执行顺序与严判 / 松判、文件管理的完整上手说明
- [LoopSong 工程 Skill](docs/skills/loopsong-project/SKILL.md)：自包含的 AI 工程生成与协作调试 Skill，可整体复制到其他项目使用；规范按主题拆分在 `references/`（工程格式 / 元件 / 组件 / 函数 / 仿真搭建 / 命令行模块 / testbench 与指标 / 事件 / 校验 / 调试 / 维护 / 调参），`examples/` 提供可运行示例工程与预期输出
- [CHANGELOG.md](CHANGELOG.md)：版本更新记录
- [LICENSE](LICENSE)：MIT License

问题反馈与功能建议欢迎提交到 [GitHub Issues](https://github.com/Gold-RsC/LoopSong/issues)。
