/** 参数层：eval 模块及子命令帮助文本。 */
export const EVAL_HELP = `eval — 评估与调参

用法：
  npm run sim -- eval evaluate [选项]   按 testbench 评估指标
  npm run sim -- eval sweep [选项]      参数扫描（有 testbench 时自动按评估结果排序）

查看子命令选项：
  npm run sim -- eval evaluate --help
  npm run sim -- eval sweep --help
`

export const EVAL_EVALUATE_HELP = `eval evaluate — 按 testbench 评估指标

用法：
  npm run sim -- eval evaluate -p <工程.json> [选项]

选项：
  --project, -p <文件>          工程 JSON 路径
  --testbench <文件>            外部 testbench JSON（结构同工程内的 testbench 字段）
  --ticks, -n <整数>            覆盖运行 tick 数
  --seconds, -s <秒>            覆盖运行秒数
  --events <文件>               事件文件，与 testbench / scenario 事件合并
  --at-tick <tick>:<path>=<值>  内联 tick 事件，可重复
  --at-seconds <秒>:<path>=<值> 内联秒事件，可重复
  --set <path=值>               覆盖参数，可重复
  --json <文件>                 写出评估结果 JSON（含 warnings / baseline 字段）
  --baseline <文件>             与之前 eval evaluate 输出 JSON 对比，记录回归 / 缺失 / 新出现 / 容差变化
  --baseline-tolerance <数值>   数值变化超过容差时记录为 changed（需配合 --baseline）
  --fail-on-regression          当前评估通过但 baseline.ok=false 时返回 1（需配合 --baseline）
  --report <文件.md>            写出 Markdown 评估报告（目前只支持 .md）
  --quiet                       只输出错误与最终文件信息；无 --json 时输出 JSON

返回码：
  0 全部指标通过；1 指标未达标（failureKind=metric）或 --fail-on-regression 触发；2 配置 / 校验 / 编译错误（config）；3 运行错误（runtime）。

示例：
  npm run sim -- eval evaluate -p proj.json --json eval.json --quiet
  npm run sim -- eval evaluate -p proj.json --testbench goals.json --quiet
  npm run sim -- eval evaluate -p proj.json --events events.json --at-tick 40:load.current=5 --quiet
  npm run sim -- eval evaluate -p proj.json --baseline prev.json --report report.md --quiet
`

export const EVAL_SWEEP_HELP = `eval sweep — 参数扫描

用法：
  npm run sim -- eval sweep -p <工程.json> --sweep <path=...> [--sweep ...] [选项]

--sweep 语法（至少一个，可重复）：
  path=值1,值2                 枚举取值，值按 JSON 解析（字符串直接写）
  path=起..止:步长              数值范围，步长缺省 1
  path=[JSON 数组]              直接给出数组

选项：
  --project, -p <文件>          工程 JSON 路径
  --testbench <文件>            外部 testbench JSON
  --ticks, -n <整数> / --seconds, -s <秒>  覆盖单个候选运行时长
  --events <文件> / --at-tick / --at-seconds  候选运行事件（与 testbench / scenario 事件合并）
  --set <path=值>               候选公共覆盖参数，可重复
  --json <文件>                 写出扫描结果 JSON
  --sweep-top <n>               只把排名前 n 个候选写入 candidates（sweep.total 仍为完整数量）
  --quiet                       只输出错误与最终文件信息；无 --json 时输出 JSON

有 testbench 时按 passed → score → violationExcess → 生成顺序排序输出 evaluation；无 testbench 时输出
signals / summary / events。候选数量上限 5000。返回码：至少一个候选成功为 0，全部失败为 1，用法 / 路径错误为 2。

示例：
  npm run sim -- eval sweep -p proj.json --sweep pi.kp=1,2,4 --sweep pi.ki=10..100:30 --json sweep.json --quiet
  npm run sim -- eval sweep -p proj.json --sweep mode='["sine","square"]' --quiet
`
