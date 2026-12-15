<div align="center">

<img src="public/favicon.svg" width="76" height="76" alt="LoopSong logo" />

# LoopSong

**把控制回路、组件与触发逻辑拖进浏览器。**

把 `函数发生器 → PID / QPR → 被控对象 → 示波器` 拖成一张图；也可以把任意子图封装成可复用组件，实时观察波形，边跑边调参。

**[在线体验 LoopSong →](https://gold-rsc.github.io/LoopSong/)**

[![Live Demo](https://img.shields.io/badge/Live%20Demo-online-3ecf8e.svg)](https://gold-rsc.github.io/LoopSong/)
[![CI](https://github.com/Gold-RsC/LoopSong/actions/workflows/ci.yml/badge.svg)](https://github.com/Gold-RsC/LoopSong/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-3ecf8e.svg)](LICENSE)
[![Version](https://img.shields.io/github/package-json/v/Gold-RsC/LoopSong?color=4ea8ff)](package.json)
[![Tests](https://img.shields.io/badge/unit%20tests-259%20passed-3ecf8e.svg)](#质量与性能)
[![E2E](https://img.shields.io/badge/e2e-53%20passed-3ecf8e.svg)](#质量与性能)
[![React](https://img.shields.io/badge/React-18-61dafb.svg?logo=react&logoColor=white)](package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-6-3178c6.svg?logo=typescript&logoColor=white)](package.json)
[![Vite](https://img.shields.io/badge/Vite-8-646cff.svg?logo=vite&logoColor=white)](package.json)

[在线 Demo](https://gold-rsc.github.io/LoopSong/) · [功能](#功能) · [快速开始](#快速开始) · [示例库](#示例库) · [操作速查](#操作速查) · [架构](#架构) · [控制算法](#控制算法) · [贡献](#贡献) · [GitHub](https://github.com/Gold-RsC/LoopSong)

</div>

![LoopSong 暗色主题：VCM 闭环示例运行中](docs/screenshots/editor-dark.png)

<p align="center"><sub>暗色主题 · 单相逆变器 VCM 闭环运行中，示波器 Auto 触发已锁定波形</sub></p>

|                                亮色主题                                 |                                  电赛示例库                                  |
| :---------------------------------------------------------------------: | :--------------------------------------------------------------------------: |
| <img src="docs/screenshots/editor-light.png" alt="LoopSong 亮色主题" /> | <img src="docs/screenshots/example-library.png" alt="LoopSong 电赛示例库" /> |

## 这是什么

LoopSong 是一个**纯浏览器端**的控制系统建模、仿真与调参工作台，面向电赛、课程实验和嵌入式控制算法验证：

- 用节点和连线搭建控制回路；可把任意子图封装成可嵌套组件，复用对象与算法；
- 内置电赛算法组件库：滤波、SOGI、SPLL、正弦分析器、功率计、SPWM 调制器、功率级开关电路与 P / PI / PD / PID / PR / QPR；
- 组件支持触发子系统：把 `data_ready`、逻辑 bool 或触发脉冲接到「触发」输入，组件只在触发时执行并保持状态；
- 常数输入可标记为 `constexpr`，只在启动时求值一次，输出保持为常数，不参与后续 tick 调度；常量源固定启用 constexpr；
- 任何输入端口未接线时可以直接设定常数（如求和 `b=1` 实现 `a+1`），接线后设定值自动停用；组件实例输入与组件内部块同样支持；
- 函数库可导入自己的 `.js` 实现，绑定 Init / Update / Reset / Trigger，像元件一样拖入画布并整体导出；
- 仿真跑在 Web Worker 里，UI 不卡顿；20,000 tick/s 是硬指标，典型 100 块场景实测约 74,000 tick/s，按顺序推进不跳 tick；
- 控制器实现与 STM32 增量式 PI / QPR 模板对齐，参数可直接映射到嵌入式代码；
- 相同工程 + 相同种子 + 相同 tickRate 下结果可复现；
- 工程保存为 JSON，无后端、无账号体系，数据不离开本机；底部信息条提供 GitHub 项目、联系作者邮箱与关于 / 开源致谢入口；
- 提供 [AI 工程生成指南](docs/AI_PROJECT_GUIDE.md)：其他 AI 只需产出一个工程 JSON 即可导入，内置组件 / 函数引用会在导入时自动补齐。

## 功能

| 模块        | 能力                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 画布 / 编辑 | React Flow 节点画布，拖拽或单击添加元件；端口拖线、点击端口再点目标节点均可连线；连线可选中删除；100 步撤销 / 重做；亮色 / 暗色主题。顶栏左侧为工程名、文件 / 设置菜单、撤销 / 重做与「编辑模式 / 调试模式 / 专注画布」一键布局预设，右侧为运行控制与状态。左库 / 属性面板可拖拽调宽并折叠，示波器面板可拖拽调高、折叠或全屏，拖过阈值可直接折叠 / 展开，双击分隔条恢复默认；分隔条、折叠、弹窗、菜单与游标均支持键盘操作及清晰焦点提示。                                                                                                                                                                                                                                                                                                                                                              |
| 控制器      | P-only、增量式 PI、PD、PID、PR、QPR；`period` / `offset` 触发；输出限幅即抗饱和；前馈、复位初值、微分低通与微分对象可配置。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 信号与对象  | 最小块：变量（可由 set 输入写入）、函数发生器（正弦 / 方波 / 三角 / 锯齿 / 脉冲 / 阶跃 / 斜坡 / 噪声等）、求和、增益、乘法、除法、积分、饱和、单位延迟。复杂对象全部由这些最小块在组件内搭建。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 用户组件    | 左侧库面板通过「元件库 / 组件库 / 函数库」标签切换；用选区创建组件；自定义接口数量与参数名称；组件可嵌套；双击组件主体进入编辑器，点击外部保存退出；组件按库分组、整库导入/导出，可新建空白组件，并可删除组件或整库。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 用户函数    | 导入 `.js`；绑定 Init / Update / Reset / Trigger 生命周期；结构化接口编辑器；输出可声明 number / bool / trigger；内置代码编辑器；单击或拖入画布；编辑后同步工程内实例；整库导出 `.functions.json`。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 触发        | 组件可选触发输入；`data_ready` 与逻辑 bool 可直接作为触发源；触发输出支持上升沿 / 下降沿 / 为 1 时持续；被触发组件按子系统执行并保持输出。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 常量表达式  | 常数输入的元件、已全部标记的组件和纯函数可标记 `constexpr`，常量源固定启用；启动时按拓扑序求值一次，之后退出调度队列；上游常数或参数变化时自动重新折叠；节点以虚线边框和 `constexpr` 角标区分。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 示波器      | 8 通道；通道开关；时基 / Y 倍率 / 触发电平任意输入（绘图区滚轮也可调 Y 倍率），触发支持 Holdoff 与可调预触发比例；纵轴刻度按间距自动提高小数精度；Auto / Normal / Free 触发（边沿 / 电平 / 源），触发位置带「触发」标签；控制区按显示 / 触发 / 游标 / 测量与分析 / 导出分组，点击覆盖式横向展开、鼠标移出自动收起；支持全屏显示与 `Esc` 退出；悬停十字线读取时间 / 纵轴 / 各通道值 / 样本序号与 tick，支持吸附采样点 / 过零点 / 极值、方向键 / Home / End 微调、`Esc` 清除；左右拖动框选显示 `Δt`、`1/Δt` 与各通道首尾值 / 变化量 / 最小 / 最大 / 平均 / RMS；「测量」弹窗以通道对比表显示 6 位小数的频率与周期、THD、最大 / 最小 / 峰峰值 / 均值 / RMS，并提供 FFT 幅值谱 / 相位谱切换图表与含基波的谐波矩阵并排对比各通道 1–10 次谐波；支持导出区间 CSV、波形 PNG 与 CSV，直接使用仿真暂停冻结波形。 |
| 示例库      | 11 个电赛常见搭法，覆盖电源、逆变、电机、温控、信号与噪声滤波。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 工程管理    | 新建工程（覆盖确认）、JSON 保存 / 加载、Markdown 工程报告导出、未保存修改标记与刷新前拦截提示；zod 校验、语义诊断、未连接必需端口红点提示；运行中增量下发参数，波形即时更新且 tick 不归零；运行错误会显示元件、端口、tick 与输入 / 参数，并标红对应节点；节点坐标随工程保存，支持 `--audit-layout` 检查重叠、间距与接口方向。                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

## 快速开始

要求 Node.js `^20.19.0 || >=22.12.0`（Vite 8 要求），推荐使用最新 LTS。

```bash
git clone https://github.com/Gold-RsC/LoopSong.git
cd LoopSong
npm install
npm run dev            # http://localhost:5173
```

生产构建：

```bash
npm run build          # 类型检查 + 静态构建，输出 dist/
npm run preview        # 本地预览构建结果
```

常用质量命令：

```bash
npm run test           # Vitest 单元 / 集成 / 示例 / 组件测试（259 项）
npm run verify         # ESLint + 测试 + 构建 + 生产依赖许可证审计
npm run test:e2e       # Playwright E2E，默认使用系统 Edge
npm run test:all       # 单元测试 + 性能基准
npm run test:bench     # 20k tick/s 吞吐基准（100 / 200 块）
npm run social-preview # 按 package.json 版本号重新生成 1280×640 社交预览图
```

E2E 默认使用 Microsoft Edge（`channel: 'msedge'`）。没有 Edge 时可安装 Playwright Chromium：

```bash
PLAYWRIGHT_CHANNEL=chromium npm run test:e2e
```

`dist/` 为纯静态产物并使用相对资源路径，可直接部署到 GitHub Pages 子路径或任意静态托管。主包约 858 KB（gzip 约 274 KB），函数代码编辑器按需加载约 507 KB（gzip 约 171 KB），无需后端服务。

### 命令行仿真

不启动浏览器也可以直接运行工程并导出数据：

```bash
# 跑 2 秒，按示波器通道导出 CSV
npm run sim -- --project path/to/project.json --seconds 2 --csv out.csv

# 跑固定 tick 数，选择指定信号
npm run sim -- -p project.json -n 40000 --signal gain.y --csv run.csv

# 覆盖参数做批量实验，并导出最终值 JSON
npm run sim -- -p project.json -n 20000 --set pi.kp=2 --set pi.ki=80 --json result.json

# 查看工程里所有可导出的运行时信号
npm run sim -- -p project.json --list-signals

# 检查节点重叠、间距与组件接口方向
npm run sim -- -p project.json --audit-layout
```

常用参数：

| 参数                       | 说明                                                         |
| -------------------------- | ------------------------------------------------------------ |
| `--ticks, -n <整数>`       | 运行指定 tick 数                                             |
| `--seconds, -s <秒>`       | 运行指定秒数（按工程 `tickRate` 换算）                       |
| `--csv <文件>`             | 导出 `tick,time,信号...` CSV                                 |
| `--json <文件>`            | 导出最终 tick / time / 信号值 JSON                           |
| `--signal <blockId.port>`  | 指定信号，可重复；支持组件内部运行时 id（如 `inst::gain.y`） |
| `--scope <scopeId>`        | 指定用哪个示波器的通道作为默认信号                           |
| `--sample-every <整数>`    | CSV 采样间隔，默认每个 tick 采样                             |
| `--set <blockId.param=值>` | 覆盖顶层块参数，值按 JSON 解析，可重复                       |
| `--list-signals`           | 列出运行时块输出后退出                                       |
| `--audit-layout`           | 检查节点重叠、间距与组件接口方向后退出                       |
| `--quiet`                  | 只输出错误与最终文件信息                                     |

- 命令行固定以 `max` 模式尽可能快地推进，不受实时节拍限制。
- 未指定 `--signal` 时优先使用示波器通道源；没有示波器则导出顶层基础块输出。
- 信号名使用运行时块 id；组件内部块带实例前缀（`inst::inner.port`），用 `--list-signals` 查看。组件实例的对外输出不直接以实例 id 出现；推荐把示波器接到组件输出，或使用内部输出别名。
- CSV 每个采样点对应执行后的 tick；`--ticks 5` 会得到 5 行数据（另有表头）。
- 运行时出现 NaN / Inf 或块异常会立即停止，并打印元件、端口、tick、输入与参数。
- `--audit-layout` 返回 0 表示布局通过；返回 1 表示存在重叠、间距过小或接口方向问题。

### 部署到 GitHub Pages

**在线体验：<https://gold-rsc.github.io/LoopSong/>**

仓库包含 `.github/workflows/deploy.yml`，推送 `main` 或手动运行 **Deploy to GitHub Pages** 即可构建并发布 `dist/`：

1. 仓库 `Settings → Pages → Build and deployment → Source` 选择 **GitHub Actions**；
2. 推送 `main`，或在 Actions 页面手动运行 **Deploy to GitHub Pages**；
3. 首次部署完成后访问 <https://gold-rsc.github.io/LoopSong/>。

`vite.config.ts` 使用相对路径 `base: './'`，因此部署在 `/LoopSong/` 子路径下仍能正确加载 JS、CSS、Worker 与图标。

## 示例库

「设置 → 打开示例库」载入以下工程，全部可以直接运行、保存或继续修改：

| 示例                | 主要内容                                                        |
| ------------------- | --------------------------------------------------------------- |
| 单相逆变器 VCM 闭环 | 前馈 + PI 电压外环 + QPR 电流内环 + LC，24V RMS / 50Hz          |
| Buck 恒压变换器     | 12V 阶跃 → 增量 PI 电压环 → 占空比限幅 → Buck LC                |
| Buck 恒流电子负载   | 2A 恒流 → PI 电流环 → Buck LC，观察电流跟踪                     |
| 直流电机调速        | 速度环 PI + 直流电机组件                                        |
| 温度 PID 控制       | 60°C 阶跃 → 增量 PID → 一阶加热对象，0~100% 限幅                |
| 二阶系统 PID 调参   | ωn=10、ζ=0.1 的欠阻尼对象，练习 Kp / Ki / Kd 与超调             |
| 并网电流环 QPR      | 2A RMS / 50Hz 参考 → QPR → 桥增益 → LC，交流量跟踪              |
| Buck 电压电流双闭环 | 电压外环输出电流参考，电流内环输出占空比                        |
| 直流电机双闭环调速  | 转速外环 + 电流内环，观察限流与调速过程                         |
| 直流电机位置环      | 位置 P + 转速 PI 串级，转速积分得到位置                         |
| 正弦 + 噪声滤波     | 50Hz 正弦叠加可复现噪声，经 100Hz 二阶低通；用 ch1 触发稳定显示 |

VCM（电压源模式）示例拓扑：

```
参考正弦 50 Hz ──► PI 电压外环 ──┐
       │                        ├─► Σ 电流参考 ──► QPR 电流内环 ──► 增益 K=Vdc ──► LC ──► u_o
       ├─► 1/R 电阻前馈 ─────────┤                                           │
       └─► C·ω 电容前馈（余弦）──┘                                           └── 反馈 i_L / u_o
```

- 参数：`U_ref = 33.9 V` 峰值（24 V RMS）、`L = 2 mH`、`C = 10 µF`、`R = 12 Ω`、`Vdc = 48 V`；
- 软启动 0.2 s；PI 输出限幅 ±2 A，QPR 输出（调制）限幅 ±1；
- 模拟结果：输出电压约 23.9 V RMS / 50 Hz，参考与反馈基本重合；示波器 4 通道（参考、u_o、i_L、电流参考）。

所有示例都有单元测试：编译无错误、运行 2 s、输出有限值，并校验关键稳态结果。

## 组件系统

界面里的「元件」只保留最小块；控制器与电赛算法组件封装在组件库中。示例工程所需的 LC、直流电机、一阶 / 二阶对象等物理对象定义随工程自身保存在 `components` 中，以 `example.*` 标识，只在加载对应示例时作为「示例对象」分组出现，不属于全局内置元件库；未使用的旧对象预设已删除。

左侧库面板通过「元件库 / 组件库 / 函数库」标签切换；组件库按「基础 / 滤波 / 测量 / 功率级 / 控制器 / 示例对象 / 本地 / 导入」分组，所有组件节点使用同一颜色。组件库搜索框下方可直接导入 `.library.json` 组件库。组件实例只暴露输入/输出接口和参数，内部图不占画布；组件内部嵌套其他组件时，编辑器中直接显示嵌套组件节点，不再展开其内部图。

### 内置算法组件库

内置算法组件库把基础算法、滤波、交流测量、功率级与控制器封装为可直接拖入的组件，并按「基础 / 滤波 / 测量 / 功率级 / 控制器」分组；内部全部由求和、增益、乘法、除法、单位延迟、正弦 / 余弦、开方、atan2 等可见基础块搭建。功率级组件是平均开关模型，不展开 PWM 纹波。

#### 基础

| 组件                | 输入                         | 输出       |
| ------------------- | ---------------------------- | ---------- |
| SOGI 正交信号发生器 | u、freq（频率输入，单位 Hz） | α、β       |
| 软启动              | 目标值；参数 step、start     | 软启动输出 |

`SOGI 正交信号发生器` 是可复用组件；`SOGI 单相锁相环`、`正弦分析器`、`单相功率计` 内部直接嵌套该组件，不再把 SOGI 的 40 多个底层块展开复制到各自图中。

`软启动` 与模板 `control/common/soft_start` 一致：每次调用最多向目标移动 `step`，进入一个 `step` 范围后直接等于目标，上电从 `start` 开始；`step` 按每次调用计，不乘 `dt`。

#### 滤波

| 组件                    | 主要参数                          | 输出 |
| ----------------------- | --------------------------------- | ---- |
| 滑动平均滤波（5点）     | initial、out_min、out_max         | y    |
| Kalman 滤波             | Q、R、out_min、out_max、initial   | y    |
| 谐波抑制滤波（2/3/5次） | gain_2、gain_3、gain_5、grid_freq | y    |

#### 测量

| 组件              | 主要参数                          | 输出                                                             |
| ----------------- | --------------------------------- | ---------------------------------------------------------------- |
| SOGI 单相锁相环   | grid_freq、ωn、ζ                  | fo、θ、sin、cos、u_Q、u_D                                        |
| 正弦分析器        | grid_freq、min/max_freq、幅值门限 | rms、freq、amplitude、theta、rms_total、dc_offset、ready、locked |
| 单相功率计        | grid_freq、min/max_freq           | P、Q、S、PF、Vrms、Irms、freq、ready、locked                     |
| DC Meter 直流测量 | window_size（0=无限）             | average、ripple、min_value、max_value、data_ready                |

#### 功率级

| 组件                | 输入                   | 输出                                    |
| ------------------- | ---------------------- | --------------------------------------- |
| 半桥 Buck 开关电路  | d、Vin                 | v_out、i_L、i_C、i_load、i_in           |
| 半桥 Boost 开关电路 | d、Vin                 | v_out、i_L、i_C、i_load、i_in           |
| 四管 Buck-Boost     | d、Vin                 | v_out、i_L、i_C、i_load、i_in           |
| 全桥单相逆变        | d（0.5 为零输出）、Vin | v_out、i_L、i_C、i_load、i_in、v_bridge |

四个组件均使用 L、C、死区 `Td`、开关频率 `fsw`、负载 `R`、`no_load` 和 `iL0` / `vout0` 初值作为参数，参数本身不强制上下限。勾选 `no_load` 时负载电流固定为 0，不再依赖 `R`；非空载时按 `v_out / R` 计算。死区按 `Td·fsw` 折算为有效占空比损失，并随电感电流方向改变；开关频率只用于死区换算，不产生 PWM 纹波。

空载时理想 LC 没有阻尼：Buck 可能围绕 `d·Vin` 持续振荡，Boost / Buck-Boost 可能持续爬升；这是平均模型本身的特性。空载或极大的有限 `R` 不会产生 NaN / Infinity；非空载且 `R = 0` 属于短路，输出可能变成非有限值。

#### 控制器

P / PI / PD / PID / PR / QPR 控制器组件均为 `r` / `y` 输入、`u` 输出；SPWM 调制器为 `amp` / `freq` / 可选 `phase` 输入、`duty` / `theta` 输出。内部用求和、增益、乘法、单位延迟和饱和等基础块搭建，不再作为元件库中的原生控制器块提供（旧工程中的原生控制器块仍可加载运行）。

| 组件            | 主要参数                                     | 说明                                                                                    |
| --------------- | -------------------------------------------- | --------------------------------------------------------------------------------------- |
| P 控制器        | Kp、out_min、out_max                         | 位置式 `u = clamp(Kp·e)`                                                                |
| PI 控制器       | Kp、Ki、out_min、out_max、initial_output     | 与模板 `control/common/pid` 一致：`Δu = Kp·Δe + Ki·e`                                   |
| PD 控制器       | Kp、Kd、out_min、out_max、initial_output     | 增量式 PD，D 为误差二阶差分，不除以 dt                                                  |
| PID 控制器      | Kp、Ki、Kd、out_min、out_max、initial_output | 增量式 PID，D 为误差二阶差分；输出限幅即抗饱和                                          |
| PR 控制器       | Kp、Kr、f0、out_min、out_max                 | 理想比例谐振，Tustin 离散                                                               |
| QPR 控制器      | Kp、Kr、f0、wc、out_min、out_max             | 与模板 `control/ac/qpr` 一致的准比例谐振                                                |
| SPWM 调制器     | pwm_freq、phase_sync                         | 与模板 `control/ac/spwm` 一致：`duty = clamp(0.5 + 0.5·amp·sin_lut(theta), 0.02, 0.98)` |
| MPPT 扰动观察法 | step、min_duty、max_duty、period             | 每 period 拍比较输入功率；功率下降则反转扰动方向                                        |

这些组件的采样步长直接取当前工程的 `tickRate`（通过「仿真时钟」块的 `dt`），对应模板里的 `measure_freq` / `sample_freq` / `isr_freq`，不需要再单独填写采样频率。`SOGI 单相锁相环` 与模板一致，`u_D` 在锁定时约为输入基波峰值；`正弦分析器` 与 `单相功率计` 的 `data_ready` 由内部脉冲器整理为每基波周期一个 tick 的触发脉冲，等价于模板 `Sin_Analyzer_Data_Ready()` / `Power_Meter_Data_Ready()` 每个 tick 被调用一次并消费一次结果。

`DC Meter 直流测量` 与模板 `measure/dc/dc_meter` 一致：`window_size > 0` 时按窗口统计 average、ripple 与 min/max；`window_size = 0` 时无限窗口逐点更新，`data_ready` 每 tick 为高，等价于每个 tick 调用一次 `DC_Meter_Data_Ready()`。

`PD` / `PID` 与最新 `control/common/pid` 一致：D 项使用误差二阶差分 `e[n] − 2e[n−1] + e[n−2]`，不除以 `dt`，前两拍 D 为 0；不再提供 `Tf` 和“微分对象”参数，`Kd` 需按实际采样率重新整定。

与模板逐项对齐的细节：

- `sin_analyzer` / `power_meter` 的 SOGI 额定频率按模板 `clamp(GRID_FREQUENCY, min_freq, max_freq)` 限幅，并通过嵌套 SOGI 组件的 `freq` 输入传递。
- `filter/harmonic` 的陷波 Q 固定为模板的 `HARMONIC_FILTER_Q = 30`，不开放调节。
- 过零处理增加 `sample_count > 0` 门控，与模板一致。
- SPL 的相位状态按模板在 `θ ≥ 2π` 时减一次 `2π`，正弦 / 余弦使用模板 `dsp/sin_lut` 的 512 点查表 + 线性插值。
- QPR / PR 的 Tustin 系数分子分母同除 `k²` 后计算，避免 20 kHz 下 `a0 ≈ 1.6e9` 的大中间量；代数上与模板系数等价。
- 仿真使用 double 精度，C 模板使用 float32，因此极小量级上会有浮点差异；算法顺序、系数公式与状态更新顺序保持一致。

元件库按信号源、数学、逻辑、示波器分类；控制器已移入组件库，旧工程中的原生控制器块仍保留兼容。数学类提供求和、增益、乘除、开方、幂、指数、对数、绝对值、最值、饱和 / 限幅、取整、取余、符号、正弦 / 余弦、atan2 等；逻辑类提供比较、选择、逻辑与、或、非、异或、触发输出；另有常量、仿真时钟、累加器、采样保持等基础块。单位延迟支持初值，并可直接作为反馈环中的唯一延迟。所有输入端口未接线时都可以直接设定常数（也可清空）；求和块的比例系数按 `a/b/c/d` 输入逐项编辑并显示在端口旁；`bool` / `trigger` 输入的设定值只能是 `0` 或 `1`。

组件实例带一个可选的「触发」输入。未连接时组件按内部周期运行；连接后按触发子系统执行：触发有效的 tick，组件内部所有块按拓扑序执行一次，其余 tick 冻结内部状态并保持输出。`data_ready` 和逻辑 bool 输出可以直接作为触发源；需要边沿时使用「触发输出」元件，支持上升沿、下降沿、为 1 时持续三种形式。

信号颜色由结构推导，不是端口上的固定标签：比较 / 与 / 或 / 非 / 异或的输出按定义是 bool，并沿选择、采样保持、单位延迟和组件接口继续传播；算术运算不负责产生 bool，bool 逻辑统一用逻辑元件表达。逻辑与 / 或 / 非 / 异或、选择 cond、采样保持 enable、累加器 reset 等布尔输入会直接在端口上标绿。`data_ready` 内部经过脉冲器，结构上推导为 trigger；任何输出接到组件触发输入时，也会在这条连接上承担 trigger 角色。组件接口可在组件编辑器中声明端口类型（数值 / 布尔 / 触发），声明后实例端口按该类型着色并传播对应信号语义。

常数输入可标记为 `constexpr`：元件要求所有输入为常数；组件还要求内部元件、组件、函数全部标记；函数由用户确认后标记，并应为纯函数。常量源天然是常量表达式，固定启用且不能关闭。标记后按拓扑序在启动阶段求值一次，输出保持为常数并退出调度队列；修改上游常数或参数后，会在下一 tick 自动重新折叠。被标记的节点保留原有类别色和发光点，以虚线边框与 `constexpr` 角标区分；角标悬在节点上边框外侧，不挤占名称宽度。

组件操作：

1. **创建**：多选元件 → 属性面板「用所选元件创建组件」；或组件库标签中点「+ 新建空白组件」从零搭建。跨边界的连线会自动变成输入/输出接口。
2. **编辑**：双击组件主体进入组件编辑器；顶部修改组件名、接口和参数，画布中把接口块与内部块相连。
3. **参数绑定**：选中内部块后，在属性面板把数值/JSON 参数绑定到组件参数，实例上改参数即可驱动内部块。
4. **嵌套**：在组件编辑器里继续放置其他组件；切换到「组件库」标签后，组件既可单击放到视口中央，也可拖入画布；面包屑显示层级，「返回上层」退回父组件，点击编辑器外部保存并退出。
5. **复用**：点「保存到本地」写入 localStorage；「导出组件库」会递归包含嵌套依赖，可在其他工程中整库导入。
6. **删除**：组件库列表项右侧「×」删除单个组件，库标题右侧「×」删除整库；内置组件不可删除，使用中的组件会保留工程副本。

## 函数库

左侧「函数库」标签用于接入自己的 JavaScript 算法模块。导入 `.js` 后，在对话框中确认生命周期绑定、接口和参数，即可像元件一样放置到画布。

「算法示例」分组预置三个可直接使用的函数：正弦分析器、PI 控制器与 QPR 控制器。点击即可放置；编辑示例并保存会创建本地副本，内置示例和已放置的示例实例不会被覆盖。

- **绑定**：实现通过 `module.exports` 导出 `init`、`update`、`reset`、`trigger`（名称可自定义）。`update` 必需，接收 `ctx` 并返回 `{ 输出端口id: 数值 }`、数组或单输出标量；`trigger` 在 `update` 之后调用，返回布尔时写入唯一的 `trigger` 类型输出，也可返回 `{ 输出端口id: 数值 }`。`init` 在首次 Update 前执行，`reset` 在仿真复位时执行，二者可选。
- **上下文**：`ctx` 提供 `state`、`params`、`inputs`、`outputs`、`tick`、`time`、`dt`、`tickRate`。`state` 在复位时清空；`reset` 在复位时调用；`init` 在每个生命周期第一次执行前调用。
- **导入推断**：从 JS 函数名推断 Init / Update / Reset / Trigger 绑定（包含 `Data_Ready` / `dataReady` 形式）；缺少 `module.exports` 时自动补齐导出。绑定栏可点「从实现自动匹配」重新扫描。
- **接口**：用列表直接添加输入、输出和参数，不再手写接口 JSON；输出类型可选 `number` / `bool` / `trigger`，节点端口颜色按接口声明渲染。函数节点显示前 4 个参数，其他参数在属性面板中编辑。
- **Trigger**：可选；绑定后在每 tick 的 Update 之后调用。PI / QPR 等持续控制器不绑定 Trigger；正弦分析器绑定 `dataReady`，在 Update 置位后检查并清除 data_ready 锁存，返回一个 tick 的触发脉冲。
- **代码编辑**：内置 CodeMirror 编辑器，支持行号、语法高亮、自动缩进、括号补全、Tab 缩进、撤销 / 重做和搜索。
- **复用**：单击函数放到视口中央，或拖入画布。函数定义随块写入工程 JSON，所以单独保存工程仍然自包含；编辑函数并保存会同步更新工程内同 id 的实例。
- **导出**：函数库标题右侧 `⤓` 导出 `.functions.json`，包含接口、参数和 JS 实现；该文件可再次导入其他工程。

## 操作速查

| 操作                 | 方式                                                                                                                                                                                                                                             |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 添加元件             | 从左侧元件库拖到画布，或单击放到视口中央                                                                                                                                                                                                         |
| 连线                 | 输出端口拖到输入端口 / 目标节点主体；或点击输出端口，再点击目标节点                                                                                                                                                                              |
| 选择 / 删除          | 单击元件或连线选中；`Ctrl+A` 全选；Ctrl / Shift 点击追加；`Delete` 删除；`Ctrl+D` 复制                                                                                                                                                           |
| 自动布局             | 顶栏布局按钮、组件编辑器「自动布局」，或 `Ctrl+Shift+L`；按数据流分层重排，可撤销                                                                                                                                                                |
| 撤销 / 重做          | `Ctrl+Z` / `Ctrl+Shift+Z`                                                                                                                                                                                                                        |
| 运行控制             | `Space` 开始 / 暂停；`S` 单步；`R` 复位                                                                                                                                                                                                          |
| 保存 / 加载          | 顶栏「文件」菜单；或 `Ctrl+S` 导出 JSON、`Ctrl+O` 加载工程                                                                                                                                                                                       |
| 创建组件             | 多选元件 → 属性面板「用所选元件创建组件」，自动生成边界接口                                                                                                                                                                                      |
| 空白组件             | 组件库标签 →「+ 新建空白组件」，随后添加接口、参数和内部块                                                                                                                                                                                       |
| 放置组件             | 切换到「组件库」标签，单击放到视口中央，或拖入画布                                                                                                                                                                                               |
| 组件库               | 左侧标签切换；搜索框下方导入 `.library.json`，组件按库分组                                                                                                                                                                                       |
| 编辑组件             | 双击组件主体进入；点击外部或「返回上层」退出                                                                                                                                                                                                     |
| 触发组件             | 把 `data_ready`、逻辑 bool 或触发输出接到组件「触发」端口；不接则按原周期运行                                                                                                                                                                    |
| 组件复用             | 从组件库选择内置 / 本地 / 导入库组件；组件可继续嵌套                                                                                                                                                                                             |
| 导入函数             | 函数库标签 →「导入 / 绑定」，选择 `.js` 或 `.functions.json`                                                                                                                                                                                     |
| 放置函数             | 单击放到视口中央，或拖入画布；编辑函数后工程实例自动同步                                                                                                                                                                                         |
| 删除组件 / 库        | 组件项或库标题右侧「×」；使用中或内置组件会有保护提示                                                                                                                                                                                            |
| 运行中调参           | 暂停锁定拓扑；参数从下一 tick 生效，示波器不归零                                                                                                                                                                                                 |
| 示波器               | 点击通道开关；直接输入时基 / Y 倍率 / 触发电平；鼠标悬停读数、左右拖动测区间（可吸附 / 方向键微调）；点击展开「显示 / 触发 / 游标 / 测量与分析 / 导出」功能组；「测量」弹窗对比各通道统计与谐波 THD；导出区间 CSV / 波形 PNG；运行中可改触发参数 |
| 主题                 | 顶栏「设置」菜单切换亮色 / 暗色，localStorage 持久化                                                                                                                                                                                             |
| 示例库 / 关于 / 致谢 | 「文件 → 打开示例库」；底部信息条 →「关于 / 开源致谢」                                                                                                                                                                                           |

节点上会直接显示关键参数；所有输入端口未连接时都会显示直接设定值（已设定值的输入端口用 PCB 风格的 X 标记覆盖焊盘），接线后设定值立即停用并改用输入信号。触发 `period` / `offset` 单位为 tick，并在属性面板显示换算后的 ms。

## 架构

```mermaid
flowchart LR
    UI["React 18 + React Flow<br/>编辑器 / 属性 / 示波器"] <-->|Comlink RPC| Worker["Simulation Web Worker"]
    Worker --> Scheduler["最小堆周期调度"]
    Scheduler --> Blocks["运行时块<br/>信号源 / 控制器 / 被控对象"]
    Blocks --> Buffer["当前值 / 前一拍快照<br/>无环同 tick · 反馈回边延迟"]
    Buffer --> Blocks
    Blocks --> Scope["示波器环形缓冲<br/>触发 / 降采样 / CSV"]
    Scope --> UI
```

- **UI / 引擎分离**：React 主线程只负责编辑与绘图，仿真在 Worker 中按 tick 顺序执行；Comlink 做类型化 RPC。
- **确定性**：噪声来自 seedrandom + Box-Muller；仿真代码不使用 `Math.random()` / `Date.now()`；相同工程、种子和 tickRate 结果可复现。
- **调度**：最小堆按 `period` / `offset` / 优先级调度；连续块每 tick 更新。
- **信号**：无环连线按拓扑序在同一 tick 内传播；反馈环回边读取上一 tick 的快照，避免无解代数环，也可用单位延迟块显式表达。
- **示波器**：环形缓冲保留历史采样；触发检测在引擎侧完成，触发点固定在窗口 30% 预触发位置；UI 负责渲染、可展开功能组、游标读数与吸附、通道对比测量弹窗、谐波矩阵 / THD 分析与 CSV / PNG 导出。
- **组件**：组件定义随工程保存；编译时递归展开组件实例，接口块同 tick 透传，内部块参数可绑定到组件参数；嵌套组件用前缀隔离。
- **校验**：工程 JSON 使用 zod 解码，再做连线、必需输入、参数范围、组件接口/循环引用等语义校验。

<details>
<summary><strong>目录结构</strong></summary>

```text
src/
  engine/          # Worker 引擎：调度、编译、拓扑执行、环形缓冲、控制器
    controllers/   # PID / PR / QPR
    blocks/        # 运行时块实现
  editor/          # 画布、工具栏、属性面板、示例库与对话框
  scope/           # 示波器面板与 uPlot 绘制
  examples/        # VCM 工程与 11 个电赛示例（均使用组件封装对象）
  store/           # Zustand 工程 / 引擎 / UI 状态
  schema/          # 工程 JSON 类型、zod 校验、语义校验
  blocks/          # 元件目录与参数定义
  components/      # 用户组件：定义、预设、本地库与导出包
tests/
  unit/            # Vitest 单元 / 集成 / 示例稳定性
  bench/           # 20k tick/s 吞吐基准
  e2e/             # Playwright E2E
docs/screenshots/  # README 展示图
```

</details>

## 控制算法

| 控制器       | 实现                                                                                                                                             |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| PI（增量式） | `Δu = Kp·(e[n] − e[n−1]) + Ki·e[n]`，`u += Δu` 后限幅；`Ki` 按每次触发计（不乘 dt）；输出限幅即抗饱和。与 STM32 模板 `control/common/pid` 对齐。 |
| PID / PD     | 在增量 PI 上增加 `D = Kd·de/dt`（`Kd` 单位秒，可对 `-y`，可配一阶低通），按 `ΔD` 累加，保持增量结构。                                            |
| QPR          | Tustin 离散 `G(s) = Kp + 2·Kr·wc·s / (s² + 2·wc·s + w0²)`，`wc` 为 Hz；谐振状态每拍更新，仅对输出限幅。与模板 `control/ac/qpr` 对齐。            |
| PR           | 理想比例谐振，适合交流量跟踪。                                                                                                                   |
| P-only       | 位置式 `u = Kp·e`。                                                                                                                              |

> STM32 模板只包含 PI 与 QPR；PID / PD / PR / P-only 是在同一增量结构上的扩展。

## 质量与性能

| 项目                              | 结果                                                              |
| --------------------------------- | ----------------------------------------------------------------- |
| 单元 / 集成 / 示例 / 组件测试     | **259 项通过**（含 11 个示例、组件定义稳定性与 8 项模板逐行对照） |
| Playwright E2E                    | **53 项通过**（Edge / CI 使用 Chromium）                          |
| 本地性能基准                      | **2 项通过**（100 块 / 200 块，`npm run test:bench`）             |
| 20k 吞吐（100 块 / 8 通道）       | **约 158 ms**（要求 ≤ 1000 ms）                                   |
| 20k 吞吐（200 块 / 16 通道）      | **约 371 ms**                                                     |
| `lint` / `format:check` / `build` | 全部通过                                                          |
| 许可证审计                        | 生产依赖均为 MIT / ISC / Apache-2.0 / BSD 等宽松许可证            |
| 确定性                            | 复位 / 保存加载后 CSV 前 200 点逐点一致                           |

CI 工作流见 [`.github/workflows/ci.yml`](.github/workflows/ci.yml)：每次 push / pull request 执行 lint、格式检查、259 项单元测试、构建、许可证审计和 53 项 E2E。性能基准依赖机器性能，不在共享 runner 上作为门禁，使用 `npm run test:bench` 本地验证；完整方法与结果见 [BENCHMARK.md](BENCHMARK.md)。

## 已知限制

- 反馈环的回边保留 1 tick 状态；无环连线在同一 tick 内即时传播。需要显式延迟时使用单位延迟块。
- 连续块（积分器、乘法、除法等）每 tick 更新，`period` 固定为 1、`offset` 固定为 0。
- 表达式发生器、完整 FFT 频谱图 / 相位谱显示尚未实现（测量弹窗已提供谐波幅值与 THD 分析）。
- 组件内部暂不支持示波器；组件参数可绑定内部块参数，但嵌套组件的实例参数暂不支持跨层绑定。
- 运行中可改参数和示波器触发；拓扑、块触发与全局设置需暂停后修改。
- 工程通过 JSON 手动保存 / 加载，localStorage 自动保存未启用。
- MVP 无后端、多用户和代码生成；工程格式固定为 `version: 1`。

## Roadmap

- [x] 增量式 PI / PID、PR / QPR 控制器
- [x] Worker 引擎、20k tick/s、确定性噪声
- [x] 示波器通道开关、可编辑时基 / 倍率、引擎侧触发
- [x] 11 个电赛示例与示例库
- [x] 示波器 RMS、谐波分析与 THD
- [ ] SPWM、MPPT、并网/离网与下垂控制模板
- [ ] 控制器 C 代码导出与工程模板互转
- [ ] WASM 求解器备选与更大规模拓扑

## 贡献

欢迎 Issue、PR 和 Star ⭐。开始之前请阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。

- 提交信息使用 gitmoji 格式，例如 `:sparkles: feat: 新增 QPR 控制器块`、`:bug: fix: 修复示波器触发抖动`；
- 提交前运行 `npm run verify`；涉及 UI 的改动请同时运行 `npm run test:e2e`；
- 新增示例或控制器时补充对应单元测试；
- 依赖必须为 MIT / ISC / Apache-2.0 / BSD 等宽松许可证，不允许混入 GPL / AGPL 代码。

## 许可证与致谢

- 本项目以 **MIT** 许可证开源，见 [LICENSE](LICENSE)。
- 第三方组件与完整许可证清单：[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)、[LICENSES/](LICENSES/)。
- 应用内底部信息条的「关于 / 开源致谢」也列出了全部运行时依赖及版本、来源和许可证。
- 商业软件仅作为行为与交互参考，不复制、不反编译其代码。

## 文档

- [策划书.md](策划书.md)：需求、锁定决策、接口规格、里程碑与验收标准
- [AI_PROJECT_GUIDE.md](docs/AI_PROJECT_GUIDE.md)：给其他 AI / 自动化工具的单文件工程 JSON 契约、元件 / 组件 / 函数库目录与搭建方法
- [COMPONENT_LIBRARY_AUDIT.md](docs/COMPONENT_LIBRARY_AUDIT.md)：内置组件库的布局、接口与复杂度审查结果
- [BENCHMARK.md](BENCHMARK.md)：20k 吞吐、UI 响应性与测试环境
- [CHANGELOG.md](CHANGELOG.md)：版本变更记录
- [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)：第三方组件与许可证
- [CONTRIBUTING.md](CONTRIBUTING.md)：开发环境、提交规范与 PR 清单
