# LoopSong Skills

- [`loopsong-project`](loopsong-project/)：LoopSong 工程 JSON 的生成、修改与协作调试 Skill。

## 使用方式

整个 `loopsong-project` 目录是自包含的：包含入口 `SKILL.md` 与完整规范 `AI_PROJECT_GUIDE.md`，不依赖 LoopSong 仓库的其他文件。

复制到任意项目即可使用：

```text
<目标项目>/.claude/skills/loopsong-project/SKILL.md
<目标项目>/.claude/skills/loopsong-project/AI_PROJECT_GUIDE.md
```

之后让 AI 根据用户需求生成或修复 LoopSong 工程 JSON 即可；如果目标项目同时包含 LoopSong 源码与 `npm run sim`，Skill 会自动使用命令行仿真做校验与试跑。
