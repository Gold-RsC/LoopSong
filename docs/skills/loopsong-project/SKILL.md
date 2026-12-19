---
name: loopsong-project
description: 为 LoopSong 创建、修改或排查控制系统工程 JSON。Use when the user asks to generate a LoopSong project, convert a control-system / 电赛 requirement into LoopSong JSON, edit an existing LoopSong .json, or fix LoopSong validation or simulation errors.
---

# LoopSong 工程生成与调试

用于帮助用户构建或修复 LoopSong 工程文件（单个 `version: 1` 的 UTF-8 JSON）。本 skill 只负责**生成 / 修改工程 JSON** 以及**根据诊断与仿真结果协作调试**，不负责界面操作或快捷键说明。

本目录是**自包含 Skill**：`SKILL.md` + `AI_PROJECT_GUIDE.md`。将整个 `loopsong-project` 目录复制到其他项目的 `.claude/skills/loopsong-project/`（或任意 AI 工具可读取的 skills 目录）即可直接使用，不依赖 LoopSong 仓库中的其他文件。

## 工作流程

1. **明确任务**
   - 新建工程：确认控制对象、目标指标、关键参数、观测信号与仿真节拍；信息不足时采用合理默认值并在生成后简要说明关键假设。
   - 修改已有工程：保留与需求无关的 block id、实例 id、布局与组件定义，只改必要部分。
   - 排查问题：先读取用户提供的工程 JSON 与诊断 / 运行错误，再定位到具体元件、端口、tick、输入或参数。

2. **读取权威规范**
   - 开始生成或修改前，优先阅读本目录内的 `AI_PROJECT_GUIDE.md`。它规定了完整 schema、内置元件 / 组件 / 函数对象目录、触发作用域、反馈延迟、布局与验收清单。
   - 本 skill 与指南冲突时，以同目录的 `AI_PROJECT_GUIDE.md` 为准。

3. **搭建工程**
   - 根节点固定 `version: 1`，包含 `meta`、`global`、`blocks`、`connections`、`components`（以及可选的 `functionModules` / `functionInstances`）；不写注释、`NaN`、`Infinity`、`undefined`。
   - 能使用内置函数对象完成的功能优先使用 `functionCall` + `builtin.module.*`，避免不必要地展开大型内置组件。
   - 控制器 / 测量 / 滤波 / 功率级等子系统按指南第 8.7 节封装为组件，避免顶层暴露大量控制内部块；自定义组件必须写入 `components`，自定义函数对象必须完整写入 `functionModules`。
   - 正确设置触发关系：每个 `__trigger` 只能有一个来源；触发依赖不允许成环；`__done` 只延续触发，不算新的触发源；跨作用域条件用 bool 标志 + 逻辑 / 触发转换解耦。
   - 数据 / bool 反馈环可直接连接，不要为了“断开反馈环”添加 `unitDelay`；仅在算法确实需要一拍状态延迟时使用 `unitDelay`。
   - 按指南布局规范摆放节点：组件输入接口在左、输出接口在右，节点不重叠并留出走线空间。

4. **校验与试跑（可选，在 LoopSong 仓库环境中）**
   - 检查布局：
     ```bash
     npm run sim -- -p <工程.json> --audit-layout --quiet
     ```
   - 编译并运行一段仿真：
     ```bash
     npm run sim -- -p <工程.json> --seconds 2 --json <result.json> --quiet
     ```
   - 需要观察信号或发现信号名问题时可使用 `--list-signals`；需要覆盖参数试跑时可使用 `--set blockId.param=value`。
   - 若当前环境没有 LoopSong 仓库或命令行工具，按 `AI_PROJECT_GUIDE.md` 第 10 节逐项自检。

5. **协作调试**
   - 用户反馈校验错误、运行错误或波形不符合预期时，依据诊断中的元件 id / 类型、端口、tick、输入与参数修改完整 JSON。
   - 若诊断指向 NaN / Inf、定义域、溢出、反馈发散或函数对象源码错误，优先修正对应参数、拓扑或表达式，再返回完整工程 JSON。
   - 不输出界面操作步骤、菜单路径或快捷键；只提供修正后的工程 JSON 与必要的参数 / 假设说明。

## 交付约束

- 默认输出完整工程 JSON（单个 `.json` 文件）；不要在 JSON 中加入解释性文字。
- 不修改 LoopSong 内置组件 / 函数对象定义，也不要求把内置内容写入本地组件库 / 函数库。
- 不凭空发明不存在的元件类型、组件 id、函数模块 id 或端口 id。
- 保留用户明确要求保留的工程设置、已有实例状态配置（如 `functionInstances.initArgs`）与布局。
