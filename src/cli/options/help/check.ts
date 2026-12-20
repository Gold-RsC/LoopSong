/** 参数层：check 模块及子命令帮助文本。 */
export const CHECK_HELP = `check — 校验与布局

用法：
  npm run sim -- check validate [选项]  校验工程格式 / 语义 / 编译（可加 --audit-layout）
  npm run sim -- check layout [选项]    仅做布局审计
  npm run sim -- check autolayout [选项] 自动布局节点并写出工程

查看子命令选项：
  npm run sim -- check validate --help
  npm run sim -- check layout --help
  npm run sim -- check autolayout --help
`

export const CHECK_VALIDATE_HELP = `check validate — 校验工程

用法：
  npm run sim -- check validate -p <工程.json> [选项]

选项：
  --project, -p <文件>    工程 JSON 路径
  --set <path=值>         覆盖参数，可重复
  --audit-layout          同时执行布局审计并把问题写入 layout 字段
  --json <文件>           写出校验结果 JSON
  --quiet                 只输出错误与最终文件信息；无 --json 时输出 JSON

输出：{ project, name, ok, formatErrors, issues, compile: { ok, simulation, issues }, layout?,
presentation, signals, testbench }。返回码：0 无错误，1 有错误。

示例：
  npm run sim -- check validate -p proj.json --json validate.json --quiet
  npm run sim -- check validate -p proj.json --audit-layout --json validate.json --quiet
`

export const CHECK_AUTOLAYOUT_HELP = `check autolayout — 自动布局并写出工程

用法：
  npm run sim -- check autolayout -p <工程.json> [--out <文件> | --write] [--quiet]

按数据流分层重新排布顶层与各组件定义的节点坐标（含分组展现组件 / 嵌套组件的展开框留白），
自动避免元件、分组组件框之间的重叠与遮挡，不改变仿真语义。

选项：
  --project, -p <文件>    工程 JSON 路径（必填）
  --out <文件>            把自动布局后的工程写到新文件（不修改原文件）
  --write                 原地覆盖写入工程文件
  --quiet                 不打印写入提示
  （不指定 --out / --write 时，把自动布局后的工程 JSON 打印到标准输出）

示例：
  npm run sim -- check autolayout -p proj.json --write --quiet
  npm run sim -- check autolayout -p proj.json --out proj.layout.json --quiet
`

export const CHECK_LAYOUT_HELP = `check layout — 布局审计

用法：
  npm run sim -- check layout -p <工程.json> [选项]

选项：
  --project, -p <文件>    工程 JSON 路径
  --set <path=值>         覆盖参数，可重复
  --json <文件>           输出结构化布局结果 { project, ok, issues }
  --quiet                 通过时不输出说明，只保留结果

检查节点重叠、间距与接口方向；返回码：0 布局通过，1 存在布局问题。

示例：
  npm run sim -- check layout -p proj.json --quiet
  npm run sim -- check layout -p proj.json --json layout.json --quiet
`
