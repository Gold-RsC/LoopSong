/** 参数层：check 模块及子命令帮助文本。 */
export const CHECK_HELP = `check — 校验与布局

用法：
  npm run sim -- check validate [选项]  校验工程格式 / 语义 / 编译（可加 --audit-layout）
  npm run sim -- check pins [选项]      检查未连接输入 / 未使用输出等空引脚
  npm run sim -- check layout [选项]    仅做布局审计
  npm run sim -- check autolayout [选项] 自动布局节点并写出工程

查看子命令选项：
  npm run sim -- check validate --help
  npm run sim -- check pins --help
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
signals, testbench }。返回码：0 无错误，1 有错误。

示例：
  npm run sim -- check validate -p proj.json --json validate.json --quiet
  npm run sim -- check validate -p proj.json --audit-layout --json validate.json --quiet
`

export const CHECK_PINS_HELP = `check pins — 空引脚检查

用法：
  npm run sim -- check pins -p <工程.json> [选项]

检查工程顶层与自定义组件定义内部的空引脚（不检查内置组件内部图）：
  - 必需输入未连接且没有 inputValues 设定值 → 错误（返回码 1）
  - 可选输入未连接、输出未连接（未使用）→ 提醒（默认不影响返回码）
  - 跳过系统端口 __trigger / __done、组件外部接口自动端口与示波器可选通道
  - 已通过 inputValues 设定常数的未接线输入不视为空引脚

选项：
  --project, -p <文件>    工程 JSON 路径
  --set <path=值>         覆盖参数，可重复
  --json <文件>           写出空引脚检查结果 JSON
  --strict                存在任何空引脚（含提醒）即视为不通过（返回码 1）
  --quiet                 无 --json 时输出 JSON；有 --json 时不打印文件路径

输出：{ project, name, ok, strict, summary: { total, errors, warnings, unconnectedInputs,
unconnectedOutputs }, pins: [{ scopeKind, componentId?, scope, blockId, blockName, blockType,
direction, portId, portLabel, portKind, optional?, reason, severity, message }] }。
返回码：0 无必需输入缺失（或仅提醒且未启用 --strict），1 存在错误（或 --strict 下存在任何空引脚）。

示例：
  npm run sim -- check pins -p proj.json --json pins.json --quiet
  npm run sim -- check pins -p proj.json --strict --quiet
`

export const CHECK_AUTOLAYOUT_HELP = `check autolayout — 自动布局并写出工程

用法：
  npm run sim -- check autolayout -p <工程.json> [--out <文件> | --write] [--quiet]

按数据流分层重新排布顶层与各组件定义的节点坐标（含扁平模式组件 / 嵌套组件的展开框留白），
自动避免元件、扁平组件框之间的重叠与遮挡，不改变仿真语义。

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
