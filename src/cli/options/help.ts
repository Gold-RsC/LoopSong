export const HELP = `LoopSong 命令行仿真

用法：
  npm run sim -- --project <工程.json> [选项]
  npm run sim -- --list-functions [--json <文件>] [--quiet]
  npm run sim -- --describe-block <blockType> [--json <文件>] [--quiet]

运行时长（二选一，默认 1 秒）：
  --ticks, -n <整数>       运行指定 tick 数
  --seconds, -s <秒>       运行指定秒数（按工程 tickRate 换算）

输出：
  --csv <文件>            导出 CSV：tick,time,信号...
  --json <文件>           导出结果 JSON
  --signal <blockId.port|别名> 选择要导出的信号，可重复；默认取示波器通道源
  --scope <scopeId>       指定使用哪个示波器的通道作为默认信号
  --sample-every <整数>   CSV 采样间隔 tick，默认 1
  --summary, --measure    输出测量摘要（min/max/mean/rms/acRms/峰值因数/频率/THD/谐波/RMS包络）
  --trace <文件>          导出运行诊断：执行顺序、冻结/饱和/近零除/参数修改事件与逐块采样
  --trace-tick <tick>     记录指定 tick 的逐块快照，可重复
  --trace-from <tick>     快照区间起点（含），默认 0
  --trace-to <tick>       快照区间终点（含），默认最后一个 tick
  --trace-every <n>       区间内每 n 个 tick 记录一个快照，默认 1
  --trace-signal <ref>    只保留指定信号（运行时 id 或别名）的端口值，可重复
  --trace-max-snapshots <n> 快照数量上限，默认 200；超过时报用法错误
  --list-signals          列出运行时信号后退出；配合 --json 或 --quiet 输出 JSON
  --audit-layout          检查节点重叠、间距与接口方向后退出
  --validate              校验工程格式 / 语义 / 编译（可加 --audit-layout）并输出 JSON

查询命令（不需要运行仿真）：
  --validate [--json <文件>]       校验并输出 { ok, formatErrors, issues, compile, layout? }
  --list-signals [--json <文件>]   列出 {signal, alias, kind, unit, ...}（--quiet 输出 JSON）
  --list-functions [--json <文件>] 列出内置 + 工程自定义函数对象（无 -p 时只列内置）
  --describe-block <type> [--json <文件>] 输出基础元件定义（端口、参数、字段等）

事件调度（CLI 与 testbench 共用 schema）：
  --events <文件>         事件文件 { "events": [...] }，支持 at / when / after
  --at-tick <tick>:<path>=<值>   在指定 tick 执行前修改参数，可重复
  --at-seconds <秒>:<path>=<值>  按秒换算 tick（round(秒*tickRate)），可重复
  --events / --at-* 对普通运行、--evaluate、--sweep 均生效（--evaluate 会与场景事件合并）

设计目标 / 测试台评估：
  --evaluate              按工程 testbench（或 --testbench 文件）运行工况并逐项评估指标
  --testbench <文件>      外部 testbench JSON（结构同工程内的 testbench 字段）
  --sweep <path=值列表|起..止:步长|JSON数组>
                          参数扫描；可重复。有 testbench 时自动按评估结果排序，
                          否则输出所选信号的测量摘要

参数覆盖：
  --set <path=值>         覆盖参数，可重复；值按 JSON 解析。支持：
                            blockId.param                     顶层块 / 组件实例参数
                            blockId.inputValues.port          未连接输入的设定值
                            instance:<instanceId>.<param>     已有函数实例 initArgs
                            function:<moduleId>#<id>.<param>  函数实例 initArgs（不存在则创建）
                            component:<compId>.<blockId>.<p>  组件定义内部块参数
  --project, -p <文件>     工程 JSON 路径（除 --list-functions / --describe-block 外必需）
  --quiet                  只输出错误与最终文件信息；查询/摘要等无 --json 时输出 JSON
  --help, -h               显示本帮助

示例：
  npm run sim -- -p proj.json -s 2 --signal gain.y --summary --json result.json
  npm run sim -- -p proj.json -n 40000 --at-tick 4000:load.current=5 --events events.json --json result.json
  npm run sim -- -p proj.json -n 40000 --trace trace.json --trace-from 0 --trace-to 100 --trace-every 10 --trace-signal Uo
  npm run sim -- -p proj.json --evaluate --json eval.json
  npm run sim -- -p proj.json --testbench goals.json --evaluate --quiet
  npm run sim -- -p proj.json --sweep pi.kp=1..5:0.5 --sweep pi.ki=20,40,80 --json sweep.json
  npm run sim -- -p proj.json --validate --audit-layout --json validate.json --quiet
  npm run sim -- -p proj.json --list-signals --json signals.json --quiet
  npm run sim -- -p proj.json --list-functions --json functions.json --quiet
  npm run sim -- --describe-block gain --json gain.json --quiet

说明：
  - 仿真在命令行中按 "max" 模式尽可能快地推进；--evaluate 参考输出恒为 max 模式。
  - 信号名使用运行时块 id；组件内部块形如 inst::gain.y，可用 --list-signals 查看；也支持 signals 别名。
  - --evaluate 返回码：0 全部通过；1 指标未达标（failureKind=metric）；2 配置/校验/编译错误（config）；3 运行错误（runtime）。
  - --sweep 返回码 0 表示扫描完成且至少一个候选成功；候选失败记录 error / errorKind 字段。
  - 事件动作通过增量更新应用，不重置 tick；可用 --evaluate / --sweep 与场景事件组合。
  - --summary / --quiet 或 --json 可直接输出 JSON，便于脚本 / AI 读取。
`
