# LoopSong Skills

- [`loopsong-project`](loopsong-project/)：LoopSong 工程 JSON 的生成、校验与协作调试 Skill。

## 使用方式

整个 `loopsong-project` 目录是自包含的：入口为 `SKILL.md`，详细规范按主题拆分在 `references/` 下，不依赖 LoopSong 仓库的其他文件：

```text
<目标项目>/.claude/skills/loopsong-project/SKILL.md
<目标项目>/.claude/skills/loopsong-project/references/project-format.md
<目标项目>/.claude/skills/loopsong-project/references/blocks.md
<目标项目>/.claude/skills/loopsong-project/references/components.md
<目标项目>/.claude/skills/loopsong-project/references/functions.md
<目标项目>/.claude/skills/loopsong-project/references/building.md
<目标项目>/.claude/skills/loopsong-project/references/cli/overview.md
<目标项目>/.claude/skills/loopsong-project/references/cli/sim.md
<目标项目>/.claude/skills/loopsong-project/references/cli/eval.md
<目标项目>/.claude/skills/loopsong-project/references/cli/check.md
<目标项目>/.claude/skills/loopsong-project/references/cli/query.md
<目标项目>/.claude/skills/loopsong-project/references/cli/overrides.md
<目标项目>/.claude/skills/loopsong-project/references/events.md
<目标项目>/.claude/skills/loopsong-project/references/testbench/overview.md
<目标项目>/.claude/skills/loopsong-project/references/testbench/metrics.md
<目标项目>/.claude/skills/loopsong-project/references/testbench/expressions.md
<目标项目>/.claude/skills/loopsong-project/references/testbench/cross-scenario.md
<目标项目>/.claude/skills/loopsong-project/references/tuning.md
<目标项目>/.claude/skills/loopsong-project/references/validation.md
<目标项目>/.claude/skills/loopsong-project/references/debugging.md
<目标项目>/.claude/skills/loopsong-project/references/maintenance.md
<目标项目>/.claude/skills/loopsong-project/examples/README.md
<目标项目>/.claude/skills/loopsong-project/examples/control-flow-demo.json
<目标项目>/.claude/skills/loopsong-project/examples/metrics-demo.json
<目标项目>/.claude/skills/loopsong-project/examples/cross-scenario-demo.json
<目标项目>/.claude/skills/loopsong-project/examples/events-demo.json
```

`examples/` 提供 4 个可直接导入 / 命令行评估的完整示例工程与预期输出。

复制整个 `loopsong-project` 目录即可直接使用。AI 会先读 `SKILL.md`，再按任务类型读取对应参考文件；如果目标项目包含 LoopSong 源码与 `npm run sim`，还可进行命令行校验与试跑。
