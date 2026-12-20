# query：结构化查询

> `query` 模块用于列出运行时信号、函数对象与基础元件定义，以及查看单个函数对象详情。统一支持 `--json <文件>` 或 `--quiet` 直接输出 JSON。

## 1. `query signals`

```bash
npm run sim -- query signals -p project.json --json signals.json --quiet
```

- 需要 `-p <工程.json>` 并完成编译；
- 输出数组 `[{ signal, alias, aliases, blockId, blockName, blockType, port, portLabel, kind, unit }]`；
- 不带 `--json` / `--quiet` 时输出文本列表（每行 signal / type / name）。

## 2. `query functions`

```bash
npm run sim -- query functions --json functions.json --quiet
npm run sim -- query functions -p project.json --json functions.json --quiet
```

- `--project, -p` 可省略：无 `-p` 时只列内置模块，带 `-p` 时合并工程自定义模块；
- 输出 `{ functions: [{ id, name, source: "builtin" | "project", description, params, methods, getter }] }`。

## 3. `query function`

```bash
npm run sim -- query function builtin.module.pid --quiet
npm run sim -- query function my.filter -p project.json --json filter.json --quiet
```

- 参数为函数对象模块 id `<moduleId>`；`--project, -p` 可省略，提供时合并工程自定义模块；
- 输出 `{ function: { id, name, source: "builtin" | "project", description, params, methods, getter, code } }`，其中 `code` 为模块源码（便于 AI 对照调试）；
- 模块不存在时返回 `1`。

## 4. `query block`

```bash
npm run sim -- query block gain --json gain.json --quiet
```

- 参数为元件类型名 `<type>`，如 `gain`、`sum`、`saturation`；
- 输出 `{ block: { type, label, category, description, inputs, outputs, defaultParams, fields, ... } }`；
- 类型不存在时返回 `1`。
