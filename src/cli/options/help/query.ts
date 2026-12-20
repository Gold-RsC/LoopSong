/** 参数层：query 模块及子命令帮助文本。 */
export const QUERY_HELP = `query — 结构化查询

用法：
  npm run sim -- query signals [选项]          列出运行时信号
  npm run sim -- query functions [选项]        列出内置 + 工程自定义函数对象
  npm run sim -- query function <id> [选项]    查看单个函数对象模块详情（含源码）
  npm run sim -- query block <type> [选项]     查看基础元件定义

查看子命令选项：
  npm run sim -- query signals --help
  npm run sim -- query functions --help
  npm run sim -- query function --help
  npm run sim -- query block --help

统一支持 --json <文件> 或 --quiet 直接输出 JSON。
`

export const QUERY_SIGNALS_HELP = `query signals — 列出运行时信号

用法：
  npm run sim -- query signals -p <工程.json> [选项]

选项：
  --project, -p <文件>    工程 JSON 路径（必填）
  --set <path=值>         覆盖参数，可重复
  --json <文件>           写出信号列表 JSON
  --quiet                 无 --json 时直接输出 JSON

带 --json 或 --quiet 时输出数组 [{ signal, alias, aliases, blockId, blockName, blockType, port, portLabel, kind, unit }]；
否则输出文本列表（每行 signal / type / name）。

示例：
  npm run sim -- query signals -p proj.json --json signals.json --quiet
`

export const QUERY_FUNCTIONS_HELP = `query functions — 列出函数对象

用法：
  npm run sim -- query functions [选项]

选项：
  --project, -p <文件>    可选；缺省时只列内置模块，提供时合并工程自定义模块
  --set <path=值>         覆盖参数，可重复
  --json <文件>           写出函数目录 JSON
  --quiet                 无 --json 时直接输出 JSON

输出：{ functions: [{ id, name, source: "builtin" | "project", description, params, methods, getter }] }。

示例：
  npm run sim -- query functions --quiet
  npm run sim -- query functions -p proj.json --json functions.json --quiet
`

export const QUERY_FUNCTION_HELP = `query function — 查看单个函数对象模块详情

用法：
  npm run sim -- query function <moduleId> [选项]

参数：
  <moduleId>              函数对象模块 id，例如 builtin.module.pid 或自定义模块 id

选项：
  --project, -p <文件>    可选；提供时合并工程自定义模块并优先查找
  --json <文件>           写出模块详情 JSON
  --quiet                 无 --json 时直接输出 JSON

输出：{ function: { id, name, source: "builtin" | "project", description, params, methods, getter, code } }；
code 为模块源码。模块不存在返回 1。

示例：
  npm run sim -- query function builtin.module.pid --quiet
  npm run sim -- query function my.filter -p proj.json --json filter.json --quiet
`

export const QUERY_BLOCK_HELP = `query block — 查看基础元件定义

用法：
  npm run sim -- query block <type> [选项]

参数：
  <type>                  基础元件类型，例如 gain、sum、saturation

选项：
  --json <文件>           写出元件定义 JSON
  --quiet                 无 --json 时直接输出 JSON

输出：{ block: { type, label, category, description, inputs, outputs, defaultParams, fields, ... } }；类型不存在返回 1。

示例：
  npm run sim -- query block gain
  npm run sim -- query block gain --json gain.json --quiet
`
